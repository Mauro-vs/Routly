import { getStripe } from "../config/stripe.js";
import { ORDER_HOLD_MINUTES } from "../models/order.model.js";
import { ROLES } from "../models/role.model.js";
import { bookingRepository } from "../repositories/booking.repository.js";
import { cartRepository } from "../repositories/cart.repository.js";
import { cartItemRepository } from "../repositories/cartItem.repository.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { experienceRepository } from "../repositories/experience.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { idempotencyKeyRepository } from "../repositories/idempotencyKey.repository.js";
import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { orderRepository } from "../repositories/order.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { isAdminUser } from "../utils/access.js";
import { conflict, createError, notFound, withCode } from "../utils/errors.js";
import { toCents, toEuros } from "../utils/money.js";
import { buildSku } from "../utils/sku.js";
import { withTransaction } from "../utils/transaction.js";
import { BUYABLE_ITEM_STATUSES, cartService } from "./cart.service.js";

/*
 * Los pedidos (/api/orders): pasar del carrito a unas reservas sin pagar, con sus plazas apartadas
 * ORDER_HOLD_MINUTES, y soltarlas si no se pagan (caducar) o si el rider se arrepiente (cancelar).
 * Cobrar es cosa de Stripe (services/payment.service.js), pero el único que confirma las reservas
 * es este service (markPaid), cuando Stripe ya ha dicho que está cobrado.
 *
 *   carrito ──create──▶ pedido pending (plazas en seatsHeld) ──markPaid──▶ paid (plazas en seatsBooked)
 *                              │
 *                              ├──15 min sin pagar──▶ expired   (expirePending)
 *                              └──el rider lo cancela──▶ cancelled (cancel)
 *
 * Cada cambio de un pedido es UNA transacción (utils/transaction.js): o se guarda entero (pedido,
 * líneas, pago, reservas, plazas y carrito vacío) o no se guarda nada. Las plazas se apartan con
 * una escritura condicional (departureRepository.hold), así dos riders a por las últimas plazas
 * nunca se pasan de la capacidad: uno las aparta y el otro recibe NOT_ENOUGH_SEATS.
 */

const HOLD_MS = ORDER_HOLD_MINUTES * 60 * 1000;

// ---------- Errores (con code, para que la web los distinga sin leer el mensaje) ----------

const cartEmpty = () => withCode(conflict("Cart is empty"), "CART_EMPTY");
const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");
const orderNotPending = () => withCode(conflict("Order is not pending"), "ORDER_NOT_PENDING");
const ownExperience = () => withCode(createError("Hosts cannot book their own experiences", 403), "OWN_EXPERIENCE");
const bookingExists = () => withCode(conflict("You already have a booking in this departure"), "BOOKING_ALREADY_EXISTS");

// Las líneas que no se pueden comprar, una por detalle: la web las señala en el carrito
function cartNotReady(lines) {
  const error = withCode(conflict("Some departures in the cart cannot be booked"), "CART_NOT_READY");
  error.details = lines.map((line) => ({ field: `items.${line._id}`, message: line.status }));
  return error;
}

// El total ha cambiado desde que el rider lo vio (un precio nuevo): tiene que verlo antes de pagar
function totalChanged(total) {
  const error = withCode(conflict("The cart total has changed"), "CART_TOTAL_CHANGED");
  error.details = [{ field: "expectedTotal", message: `the cart total is now ${total}` }];
  return error;
}

function notEnoughSeats(line) {
  const error = withCode(conflict("Not enough seats left in this departure"), "NOT_ENOUGH_SEATS");
  error.details = [{ field: `items.${line._id}`, message: "not enough seats left" }];
  return error;
}

/**
 * Un pago que llega cuando el pedido ya había soltado sus plazas (caducado o cancelado) y ya no
 * caben: markPaid deshace su transacción y payment.service.js devuelve el dinero.
 */
export class LatePaymentWithoutSeats extends Error {
  constructor() {
    super("The seats were released before the payment arrived");
  }
}

// ---------- Ayudas ----------

// Un anfitrión no reserva en sus propias experiencias
async function assertNotOwnExperiences(user, experienceIds) {
  if (user.role !== ROLES.HOST) return;
  const host = await hostRepository.findDuplicateByUser(user.id);
  if (!host) return;
  const own = await experienceRepository.findIds({ _id: { $in: experienceIds }, hostId: host._id });
  if (own.length > 0) throw ownExperience();
}

// El pedido con sus líneas, su pago y sus reservas: lo que devuelven todos los endpoints
async function present(order, { session } = {}) {
  // Una detrás de otra: dentro de una transacción, las consultas de una sesión no van en paralelo
  const items = await orderItemRepository.findByOrder(order._id, { session });
  const payment = await paymentRepository.findByOrder(order._id, { session });
  const bookings = await bookingRepository.findByOrder(order._id, { session });
  return {
    _id: order._id,
    code: order.code,
    state: order.state,
    total: order.total,
    totalCents: order.totalCents,
    totalItems: order.totalItems,
    currency: order.currency,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt,
    expiredAt: order.expiredAt,
    cancelledAt: order.cancelledAt,
    createdAt: order.createdAt,
    items: items.map(({ orderId, createdAt, updatedAt, __v, ...item }) => item),
    payment: payment && {
      _id: payment._id,
      state: payment.state,
      provider: payment.provider,
      amountCents: payment.amountCents,
      currency: payment.currency,
      lastError: payment.lastError ?? null,
      paidAt: payment.paidAt,
    },
    bookings: bookings.map((booking) => ({
      _id: booking._id,
      code: booking.code,
      departureId: booking.departureId,
      experienceId: booking.experienceId,
      seats: booking.seats,
      unitPrice: booking.unitPrice,
      totalPrice: booking.totalPrice,
      state: booking.state,
    })),
  };
}

/**
 * Cierra un pedido pending sin pagar: suelta sus plazas, sus reservas pasan a expired o cancelled y
 * su pago a cancelled. Empieza bloqueando el pedido (orderRepository.lock): si a la vez se está
 * pagando, va uno detrás del otro, y el que llega segundo ve que ya no está pending y no hace nada.
 * Devuelve el pedido cerrado, o null si ya no estaba pending (o, al caducar, si aún no le tocaba).
 */
function close(orderId, state, now = new Date()) {
  return withTransaction(async (session) => {
    const order = await orderRepository.lock(orderId, { session });
    if (!order || order.state !== "pending") return null;
    if (state === "expired" && order.expiresAt > now) return null;

    const bookings = await bookingRepository.findByOrder(orderId, { session });
    for (const booking of bookings.filter((candidate) => candidate.state === "pending_payment")) {
      await departureRepository.release(booking.departureId, booking.seats, { session });
    }
    const bookingChanges = state === "expired" ? { state: "expired" } : { state: "cancelled", cancelledAt: now };
    await bookingRepository.updateStateByOrder(orderId, "pending_payment", bookingChanges, { session });
    await paymentRepository.updateByOrder(orderId, { state: "cancelled" }, { session });
    return orderRepository.updateById(orderId, { state, [`${state}At`]: now }, { session });
  });
}

// Después de cerrar un pedido sin pagar, su PaymentIntent ya no sirve: se cancela en Stripe para que
// nadie lo pague. Fuera de la transacción (Stripe no está en MongoDB) y sin que un fallo lo pare: si
// aun así llegara a pagarse, markPaid lo trata como un pago tardío
async function cancelPaymentIntent(orderId) {
  const payment = await paymentRepository.findByOrder(orderId);
  if (!payment?.stripePaymentIntentId) return;
  try {
    await getStripe().paymentIntents.cancel(payment.stripePaymentIntentId);
  } catch (error) {
    console.warn(`Could not cancel the PaymentIntent of order ${orderId}: ${error.message}`);
  }
}

// ---------- El service ----------

export const orderService = {
  /**
   * Crea el pedido con lo que hay en el carrito, en una transacción:
   *
   *   1. bloquea el carrito (cartRepository.lock): nadie lo cambia mientras tanto
   *   2. lo recalcula (precios y plazas de ahora)
   *   3. comprueba: vacío, líneas que no se pueden comprar, total que no es el que vio el rider
   *      (expectedTotal), experiencias propias (host) y reservas que ya tiene en esas salidas
   *   4. aparta las plazas de cada línea (departureRepository.hold): si alguna no cabe, se deshace todo
   *   5. crea el pedido, sus líneas, su pago (pending) y sus reservas (pending_payment)
   *   6. vacía el carrito
   *   7. con Idempotency-Key, guarda la respuesta en la misma transacción
   */
  async create(user, { expectedTotal }, { idempotency } = {}) {
    return withTransaction(async (session) => {
      const now = new Date();
      const cart = await cartRepository.lock(user.id, { session });
      if (!cart) throw cartEmpty();
      const recalculated = await cartService.recalculate(cart, { session });
      const lines = recalculated.items;
      if (lines.length === 0) throw cartEmpty();

      const blocked = lines.filter((line) => !BUYABLE_ITEM_STATUSES.has(line.status));
      if (blocked.length > 0) throw cartNotReady(blocked);
      const totalCents = lines.reduce((sum, line) => sum + toCents(line.price) * line.quantity, 0);
      if (toCents(expectedTotal) !== totalCents) throw totalChanged(toEuros(totalCents));

      await assertNotOwnExperiences(user, lines.map((line) => line.experienceId));
      const departureIds = lines.map((line) => line.departureId);
      if ((await bookingRepository.findActiveDepartureIds(user.id, departureIds, { session })).length > 0) {
        throw bookingExists();
      }

      for (const line of lines) {
        if (!(await departureRepository.hold(line.departureId, line.quantity, { session, now }))) throw notEnoughSeats(line);
      }

      const order = await orderRepository.create(
        {
          code: buildSku("ORD", now),
          userId: user.id,
          total: toEuros(totalCents),
          totalCents,
          totalItems: lines.reduce((sum, line) => sum + line.quantity, 0),
          expiresAt: new Date(now.getTime() + HOLD_MS),
        },
        { session }
      );
      await orderItemRepository.createMany(
        lines.map((line) => ({
          orderId: order._id,
          departureId: line.departureId,
          experienceId: line.experienceId,
          seats: line.quantity,
          unitPrice: line.price,
          subtotal: line.subtotal,
          experienceTitle: line.experience.title,
          experienceSlug: line.experience.slug,
          departureSku: line.departure.sku,
          startAt: line.departure.startAt,
          endAt: line.departure.endAt,
        })),
        { session }
      );
      const payment = await paymentRepository.create({ orderId: order._id, userId: user.id, amountCents: totalCents }, { session });
      await bookingRepository.createMany(
        lines.map((line) => ({
          code: buildSku("BKG", now),
          userId: user.id,
          orderId: order._id,
          paymentId: payment._id,
          departureId: line.departureId,
          experienceId: line.experienceId,
          seats: line.quantity,
          unitPrice: line.price,
          totalPrice: line.subtotal,
        })),
        { session }
      );

      await cartItemRepository.deleteByCart(cart._id, { session });
      await cartRepository.saveTotals(cart._id, { totalItems: 0, total: 0 }, { session });

      const result = await present(order, { session });
      if (idempotency) {
        // En JSON, como sale en la respuesta: así la repetida es exactamente igual
        const body = JSON.parse(JSON.stringify({ data: result }));
        await idempotencyKeyRepository.complete(idempotency.id, { status: 201, body }, { session });
      }
      return result;
    });
  },

  /** Un pedido del usuario (el admin ve cualquiera). El de otro, 404: no se confirma que exista. */
  async find(user, id) {
    const order = isAdminUser(user) ? await orderRepository.findById(id) : await orderRepository.findByIdForUser(id, user.id);
    if (!order) throw orderNotFound();
    return present(order);
  },

  /** Un pedido por su id, sin mirar de quién es: para los pagos y el webhook. */
  async findById(id) {
    const order = await orderRepository.findById(id);
    if (!order) throw orderNotFound();
    return present(order);
  },

  /** Mis pedidos, del más reciente al más antiguo (los 50 últimos). */
  async mine(user) {
    const orders = await orderRepository.findByUser(user.id, { limit: 50 });
    return Promise.all(orders.map((order) => present(order)));
  },

  /** El rider cancela su pedido sin pagar: las plazas vuelven a la salida. */
  async cancel(user, id) {
    const order = await orderRepository.findByIdForUser(id, user.id);
    if (!order) throw orderNotFound();
    if (order.state !== "pending") throw orderNotPending();
    const cancelled = await close(id, "cancelled");
    // Otro proceso lo ha pagado o caducado justo ahora
    if (!cancelled) throw orderNotPending();
    await cancelPaymentIntent(id);
    return present(cancelled);
  },

  /**
   * Caduca los pedidos sin pagar cuyo expiresAt ya ha pasado: cada uno en su transacción, para que
   * uno que falla no frene a los demás. Lo lanza server.js cada minuto (y POST /api/orders/expire).
   * Devuelve cuántos ha caducado.
   */
  async expirePending(now = new Date()) {
    let expired = 0;
    for (const id of await orderRepository.findExpiredIds(now)) {
      if (!(await close(id, "expired", now))) continue;
      await cancelPaymentIntent(id);
      expired++;
    }
    return { expired };
  },

  /**
   * Confirma un pedido que Stripe ya ha cobrado (paymentIntent con status succeeded, ya comprobado
   * por payment.service.js). Es la ÚNICA función que confirma reservas: la usan la confirmación de
   * la web y el webhook. Una transacción que empieza bloqueando el pedido, así que si las dos llegan
   * a la vez van una detrás de otra y la segunda ve que ya está pagado:
   *
   *   paid                 no hace nada (idempotente)
   *   pending              las plazas apartadas pasan a ser suyas (departureRepository.book)
   *   expired o cancelled  pagó tarde: se vuelven a reservar si caben (bookLate); si no, lanza
   *                        LatePaymentWithoutSeats, no se guarda nada y payment.service.js reembolsa
   *
   * Devuelve el pedido pagado. Con `record` (el webhook), lo llama dentro de la misma transacción:
   * así el evento de Stripe queda marcado como tratado solo si el pedido se ha guardado.
   */
  async markPaid(orderId, paymentIntent, now = new Date(), { record } = {}) {
    try {
      return await withTransaction(async (session) => {
        if (record) await record(session);
        const order = await orderRepository.lock(orderId, { session });
        if (!order) throw orderNotFound();
        if (order.state === "paid") return present(order, { session });

        const late = order.state !== "pending";
        const bookings = await bookingRepository.findByOrder(orderId, { session });
        const from = late ? (order.state === "expired" ? "expired" : "cancelled") : "pending_payment";
        for (const booking of bookings.filter((candidate) => candidate.state === from)) {
          const ok = late
            ? await departureRepository.bookLate(booking.departureId, booking.seats, { session, now })
            : await departureRepository.book(booking.departureId, booking.seats, { session });
          if (ok) continue;
          if (late) throw new LatePaymentWithoutSeats();
          // Un pedido pending siempre tiene sus plazas apartadas: si no, check:integrity lo dirá
          throw new Error(`Order ${orderId} has no held seats in departure ${booking.departureId}`);
        }

        await bookingRepository.updateStateByOrder(orderId, from, { state: "confirmed", confirmedAt: now, cancelledAt: null }, { session });
        await paymentRepository.updateByOrder(
          orderId,
          { state: "paid", paidAt: now, stripePaymentIntentId: paymentIntent.id, stripeStatus: paymentIntent.status, lastError: null },
          { session }
        );
        const paid = await orderRepository.updateById(orderId, { state: "paid", paidAt: now }, { session });
        return present(paid, { session });
      });
    } catch (error) {
      // Mientras tanto el rider volvió a reservar esa salida: tampoco caben las de este pedido
      if (error?.code === 11000 && error.keyPattern?.departureId !== undefined) throw new LatePaymentWithoutSeats();
      throw error;
    }
  },
};
