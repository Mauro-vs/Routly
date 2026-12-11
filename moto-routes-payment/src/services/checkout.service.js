import { createHash } from "node:crypto";
import mongoose from "mongoose";
import { checkoutRequestRepository } from "../repositories/checkoutRequest.repository.js";
import { holderLockRepository } from "../repositories/holderLock.repository.js";
import { orderRepository } from "../repositories/order.repository.js";
import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { buildCode } from "../utils/codes.js";
import { conflict, createError, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { createHolderService, duplicateHolder } from "./holder.service.js";
import { presentOrder } from "./order.presenter.js";

/*
 * El checkout: del carrito (en la API) a un pedido pendiente de pago (aquí). Es una saga en tres
 * pasos (docs/adr/0001-servicio-de-pagos.md):
 *
 *   1. checkout_requests: Idempotency-Key → orderId, guardado ANTES de llamar a la API. Luego los
 *      titulares: "Soy yo" se pide a la API (GET /internal/users/:id/holder) y no se repite un
 *      documento en una salida. Si algo falla aquí, no se ha apartado nada
 *   2. POST /internal/reservations con ese orderId: la API aparta las plazas y vacía el carrito.
 *      Después, un titular por plaza y con documento si la experiencia lo pide
 *   3. una transacción propia: pedido pending + líneas + pago pending + entradas pending_payment con
 *      su titular (y su documento apartado en holder_locks), y la clave pasa a completed
 *
 * Compensaciones, si algo falla a mitad:
 *   - el paso 2 da un error de negocio (409...): no se ha creado nada; se reenvía tal cual y la
 *     clave queda libre
 *   - el paso 2 no responde: 503 STOCK_UNAVAILABLE. La clave conserva su orderId: al reintentar con
 *     la misma clave se repite el paso 2 con el mismo orderId y la API devuelve la misma reserva si
 *     ya la había hecho (nunca dos)
 *   - los titulares no cuadran con lo apartado (otro número de plazas, falta un documento) o el
 *     paso 3 falla (DUPLICATE_HOLDER con otra compra a la vez...): se sueltan las plazas (release con
 *     reason compensation). Si la API tampoco responde, su red de seguridad las suelta a los
 *     expiresAt + RESERVATION_GRACE_MINUTES. El carrito no vuelve: la web lo evita mandando un
 *     titular por plaza, que ya sabe cuántas son
 */

const reused = () => withCode(createError("Idempotency-Key was already used with a different request", 422), "IDEMPOTENCY_KEY_REUSED");
const reservationReleased = () =>
  withCode(conflict("The seats of this checkout were released: check your cart and try again with a new Idempotency-Key"), "RESERVATION_RELEASED");

// La huella del body (las claves ordenadas): la misma Idempotency-Key con otro body es un 422
const hashOf = (body) => createHash("sha256").update(JSON.stringify(Object.keys(body).sort().map((key) => [key, body[key]]))).digest("hex");

const CODE_ATTEMPTS = 3;
const isDuplicate = (error, field) => error?.code === 11000 && error.keyPattern?.[field] !== undefined;

// Sin titulares (TRANSICIÓN hasta la fase 8, schemas/order.schema.js): el comprador en la primera
// plaza de cada salida, sin documento, y las demás sin titular
const buyerOnly = (item, buyer) =>
  Array.from({ length: item.seats }, (_, index) => ({
    holder: index === 0 ? { fullName: buyer.name, email: String(buyer.email).toLowerCase(), isBuyer: true } : null,
    field: null,
  }));

/** Las entradas de una línea, una por plaza, cada una con su titular (en el orden en que llegaron) */
function ticketsFor(order, item, holders, now) {
  return holders.map(({ holder, field }) => ({
    _id: new mongoose.Types.ObjectId(),
    field,
    code: buildCode("TKT", now),
    orderId: order._id,
    orderItemId: item._id,
    userId: order.userId,
    departureId: item.departureId,
    experienceId: item.experienceId,
    hostUserId: item.hostUserId,
    startAt: item.startAt,
    endAt: item.endAt,
    priceCents: item.unitPriceCents,
    holder,
  }));
}

export function createCheckoutService({ stockClient, config }) {
  const holdMs = config.orders.holdMinutes * 60 * 1000;
  const holderService = createHolderService({ stockClient, pepper: config.holders.pepper });

  // El paso 3: todo lo del pedido en una transacción. Devuelve el pedido presentado
  async function saveOrder({ orderId, user, reservation, holders, key, now }) {
    const buyer = { name: user.name, email: user.email };
    for (let attempt = 1; ; attempt++) {
      try {
        return await withTransaction(async (session) => {
          const order = await orderRepository.create(
            {
              _id: orderId,
              code: buildCode("ORD", now),
              userId: user.id,
              buyer,
              state: "pending",
              stockState: "held",
              totalCents: reservation.totalCents,
              totalItems: reservation.totalItems,
              expiresAt: new Date(reservation.expiresAt),
            },
            { session }
          );
          const items = await orderItemRepository.createMany(
            reservation.lines.map((line) => ({
              orderId,
              departureId: line.departureId,
              experienceId: line.experienceId,
              hostUserId: line.hostUserId,
              seats: line.seats,
              unitPriceCents: line.unitPriceCents,
              subtotalCents: line.subtotalCents,
              experienceTitle: line.experienceTitle,
              experienceSlug: line.experienceSlug,
              coverImage: line.coverImage,
              departureSku: line.departureSku,
              startAt: line.startAt,
              endAt: line.endAt,
              requiresDocument: line.requiresDocument,
            })),
            { session }
          );
          const payment = await paymentRepository.create({ orderId, userId: user.id, amountCents: order.totalCents }, { session });
          const planned = items.flatMap((item) =>
            ticketsFor(order, item, holders ? holders.get(String(item.departureId).toLowerCase()) : buyerOnly(item, buyer), now)
          );
          // Cada documento, apartado en su salida: otra compra a la vez con el mismo no pasa
          for (const ticket of planned) {
            if (!ticket.holder?.documentHash) continue;
            const claimed = await holderLockRepository.claim(
              { departureId: ticket.departureId, documentHash: ticket.holder.documentHash, ticketId: ticket._id },
              { session }
            );
            if (!claimed) throw duplicateHolder(ticket.field);
          }
          const tickets = await ticketRepository.createMany(
            planned.map(({ field, ...ticket }) => ticket),
            { session }
          );
          const presented = presentOrder(order, {
            items: items.map((item) => item.toObject()),
            payment,
            tickets: tickets.map((ticket) => ticket.toObject()),
          });
          // Lo que se guarda para repetir es el JSON que verá la web
          const response = JSON.parse(JSON.stringify(presented));
          await checkoutRequestRepository.complete(user.id, key, response, { session });
          return response;
        });
      } catch (error) {
        // Un código de pedido o de entrada repetido (5 caracteres al azar por día): otro intento
        if ((isDuplicate(error, "code")) && attempt < CODE_ATTEMPTS) continue;
        throw error;
      }
    }
  }

  return {
    /**
     * Crea el pedido desde el carrito del usuario. user: { id, name, email } (de la sesión).
     * Devuelve { order, replayed }: replayed si esa Idempotency-Key ya tenía su pedido.
     */
    async checkout(user, { expectedTotal, holders }, { key, requestId, now = new Date() }) {
      if (holders) holderService.assertAvailable();
      const requestHash = hashOf(holders ? { expectedTotal, holders: holderService.forHash(holders) } : { expectedTotal });

      // 1. La clave y su orderId, antes de nada
      const { request } = await checkoutRequestRepository.findOrCreate({
        userId: user.id,
        key,
        requestHash,
        orderId: new mongoose.Types.ObjectId(),
        expiresAt: new Date(now.getTime() + holdMs),
      });
      if (request.requestHash !== requestHash) throw reused();
      if (request.state === "completed") return { order: request.response, replayed: true };
      const orderId = request.orderId;

      // 1b. Los titulares, antes de apartar nada: si falta algo, la clave queda libre
      let plan = null;
      try {
        if (holders) plan = await holderService.plan(user, holders, { requestId });
      } catch (error) {
        if (error.status < 500 || error.fromStock) await checkoutRequestRepository.remove(user.id, key);
        throw error;
      }

      // 2. Las plazas, en la API
      let reservation;
      try {
        reservation = await stockClient.reserve(
          { orderId: String(orderId), userId: String(user.id), expectedTotal, expiresAt: request.expiresAt.toISOString() },
          { requestId }
        );
      } catch (error) {
        // La API dijo que no: nada que deshacer, y la clave queda libre para volver a intentarlo
        if (error.fromStock) await checkoutRequestRepository.remove(user.id, key);
        throw error;
      }
      // Esa reserva ya no aparta nada (se compensó o la soltó la red de seguridad de la API)
      if (reservation.state !== "held") {
        const existing = await orderRepository.findById(orderId);
        if (!existing) {
          await checkoutRequestRepository.remove(user.id, key);
          throw reservationReleased();
        }
      }

      // 3. El pedido, aquí, con un titular por plaza
      try {
        const matched = plan ? holderService.match(plan, reservation.lines) : null;
        return { order: await saveOrder({ orderId, user, reservation, holders: matched, key, now }), replayed: false };
      } catch (error) {
        // Otra petición con la misma clave lo acaba de guardar (doble clic): ese es el pedido
        if (isDuplicate(error, "_id") || (await orderRepository.findById(orderId))) {
          const done = await checkoutRequestRepository.find(user.id, key);
          if (done?.state === "completed") return { order: done.response, replayed: true };
        }
        // Compensación: las plazas vuelven a la salida. Si la API no responde, las suelta ella sola
        try {
          await stockClient.release(String(orderId), { reason: "compensation" }, { requestId });
        } catch (releaseError) {
          console.error(`[${requestId ?? "-"}] Compensation release failed for order ${orderId}: ${releaseError.message}`);
        }
        await checkoutRequestRepository.remove(user.id, key);
        throw error;
      }
    },
  };
}
