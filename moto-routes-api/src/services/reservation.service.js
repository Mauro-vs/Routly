import { internalConfigFrom } from "../config/internal.js";
import { bookingRepository } from "../repositories/booking.repository.js";
import { cartRepository } from "../repositories/cart.repository.js";
import { cartItemRepository } from "../repositories/cartItem.repository.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { experienceRepository } from "../repositories/experience.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { reservationRepository } from "../repositories/seatReservation.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import { conflict, fieldError, notFound, withCode } from "../utils/errors.js";
import { toCents, toEuros } from "../utils/money.js";
import { withTransaction } from "../utils/transaction.js";
import { BUYABLE_ITEM_STATUSES, cartService } from "./cart.service.js";
import { assertNotOwnExperiences, bookingExists, cartEmpty, cartNotReady, notEnoughSeats, totalChanged } from "./checkoutRules.js";

/*
 * Las plazas de los pedidos del servicio de pagos (/internal/reservations). Pagos es dueño de los
 * pedidos; la API, de las salidas y sus plazas. Se hablan por HTTP y cada llamada es idempotente
 * por orderId, así pagos puede repetir cualquiera sin miedo (docs/adr/0001-servicio-de-pagos.md):
 *
 *   reserve   carrito → plazas apartadas (held). Repetida con el mismo orderId: la misma reserva
 *   confirm   held → plazas pagadas (book); released y late → bookLate si caben. Repetida: nada
 *   release   devuelve plazas a la salida: todas, o unas (reembolso de entradas sueltas, con releaseId)
 *   releaseStale  la red de seguridad: suelta las held que pagos no ha confirmado ni soltado a tiempo
 *
 * Cada cambio es UNA transacción que empieza bloqueando (el carrito al reservar, la reserva al
 * confirmar o soltar), y las plazas solo cambian con las escrituras condicionales de
 * departure.repository.js: nunca más plazas ocupadas que capacity, nunca negativas.
 */

// El plazo que puede pedir pagos: más que esto no tiene sentido (sus pedidos caducan a los 15 min)
const MAX_HOLD_MS = 2 * 60 * 60 * 1000;

// ---------- Errores ----------

const reservationNotFound = () => withCode(notFound("Reservation"), "RESERVATION_NOT_FOUND");
const userNotFound = () => withCode(notFound("User"), "USER_NOT_FOUND");
const orderIdTaken = () => withCode(conflict("This orderId already has a reservation of another user"), "ORDER_ID_TAKEN");
const reservationReleased = () => withCode(conflict("The seats of this reservation were released"), "RESERVATION_RELEASED");
const seatsGone = () => withCode(conflict("The seats were released and are no longer available"), "SEATS_GONE");
const notConfirmed = () => withCode(conflict("Only paid seats can be released partially"), "RESERVATION_NOT_CONFIRMED");

function releaseExceedsSeats(departureId) {
  const error = withCode(conflict("Cannot release more seats than the reservation has in this departure"), "RELEASE_EXCEEDS_SEATS");
  error.details = [{ field: `lines.${departureId}`, message: "more seats than the reservation has left" }];
  return error;
}

// ---------- Ayudas ----------

const remaining = (line) => line.seats - (line.releasedSeats ?? 0);

/** Lo que se devuelve a pagos: la foto de la reserva (contracts/internal-reservations.json). */
export function presentReservation(reservation) {
  return {
    orderId: String(reservation.orderId),
    userId: String(reservation.userId),
    state: reservation.state,
    lines: reservation.lines.map((line) => ({
      departureId: String(line.departureId),
      experienceId: String(line.experienceId),
      hostUserId: String(line.hostUserId),
      seats: line.seats,
      releasedSeats: line.releasedSeats ?? 0,
      unitPriceCents: line.unitPriceCents,
      subtotalCents: line.subtotalCents,
      experienceTitle: line.experienceTitle,
      experienceSlug: line.experienceSlug,
      coverImage: line.coverImage ? { url: line.coverImage.url, alt: line.coverImage.alt ?? "" } : null,
      departureSku: line.departureSku,
      startAt: new Date(line.startAt).toISOString(),
      endAt: new Date(line.endAt).toISOString(),
      requiresDocument: line.requiresDocument !== false,
    })),
    totalCents: reservation.totalCents,
    totalItems: reservation.totalItems,
    expiresAt: new Date(reservation.expiresAt).toISOString(),
    confirmedAt: reservation.confirmedAt ? new Date(reservation.confirmedAt).toISOString() : null,
    releasedAt: reservation.releasedAt ? new Date(reservation.releasedAt).toISOString() : null,
    releaseReason: reservation.releaseReason ?? null,
  };
}

// El anfitrión (su usuario) y si pide documento, de cada experiencia de las líneas
async function hostsAndRules(experienceIds, session) {
  const experiences = await experienceRepository.findHostsAndRules(experienceIds, { session });
  const hosts = await hostRepository.findUserIds(experiences.map((experience) => experience.hostId), { session });
  const userOfHost = new Map(hosts.map((host) => [String(host._id), host.userId]));
  return new Map(
    experiences.map((experience) => [
      String(experience._id),
      { hostUserId: userOfHost.get(String(experience.hostId)), requiresDocument: experience.requiresDocument !== false },
    ])
  );
}

// Devuelve a la salida las plazas que ocupa todavía cada línea: apartadas (held) o pagadas
async function giveBack(reservation, session) {
  for (const line of reservation.lines) {
    const seats = reservation.state === "held" ? line.seats : remaining(line);
    if (seats === 0) continue;
    const ok =
      reservation.state === "held"
        ? await departureRepository.release(line.departureId, seats, { session })
        : await departureRepository.unbook(line.departureId, seats, { session });
    // Una reserva siempre tiene sus plazas en la salida: si no, check:integrity lo dirá
    if (!ok) throw new Error(`Reservation ${reservation.orderId} has no seats in departure ${line.departureId}`);
  }
  return reservation.lines.map((line) => ({ ...line, releasedSeats: reservation.state === "held" ? line.releasedSeats ?? 0 : line.seats }));
}

// ---------- El service ----------

export const reservationService = {
  /**
   * Aparta las plazas del carrito del usuario para el pedido orderId de pagos, en una transacción:
   * bloquea el carrito, lo recalcula, comprueba lo mismo que un pedido (vacío, líneas que no se
   * pueden comprar, total, experiencia propia y plazas que ya tiene), aparta cada línea (hold),
   * guarda la foto y vacía el carrito.
   *
   * Si ese orderId ya tiene reserva (pagos repite la llamada porque no le llegó la respuesta),
   * devuelve la misma sin tocar nada. Devuelve { created, reservation }.
   */
  async reserve({ orderId, userId, expectedTotal, expiresAt }, now = new Date()) {
    const expires = new Date(expiresAt);
    if (expires <= now || expires.getTime() - now.getTime() > MAX_HOLD_MS) {
      throw fieldError("expiresAt", "expiresAt must be in the future and at most 2 hours from now");
    }

    // Lo de antes de la transacción solo lee: si el pedido ya existe, lo dice la propia transacción
    const user = await userRepository.findAuthById(userId);
    if (!user || !user.isActive) throw userNotFound();
    const buyer = { id: String(user._id), role: user.role?.name };

    try {
      return await withTransaction(async (session) => {
        // Primero el carrito: dos llamadas con el mismo orderId van una detrás de otra, y la segunda
        // ya ve la reserva de la primera
        const cart = await cartRepository.lock(userId, { session });
        const existing = await reservationRepository.findByOrderId(orderId, { session });
        if (existing) {
          if (String(existing.userId) !== String(userId)) throw orderIdTaken();
          return { created: false, reservation: presentReservation(existing) };
        }
        if (!cart) throw cartEmpty();

        const recalculated = await cartService.recalculate(cart, { session });
        const lines = recalculated.items;
        if (lines.length === 0) throw cartEmpty();
        const blocked = lines.filter((line) => !BUYABLE_ITEM_STATUSES.has(line.status));
        if (blocked.length > 0) throw cartNotReady(blocked);
        const totalCents = lines.reduce((sum, line) => sum + toCents(line.price) * line.quantity, 0);
        if (toCents(expectedTotal) !== totalCents) throw totalChanged(toEuros(totalCents));

        await assertNotOwnExperiences(buyer, lines.map((line) => line.experienceId));
        // Una compra activa por usuario y salida. Mientras convivan los dos flujos (hasta la fase 4),
        // también las reservas de los pedidos de la API
        const departureIds = lines.map((line) => line.departureId);
        const taken = [
          ...(await reservationRepository.findActiveDepartureIds(userId, departureIds, { session })),
          ...(await bookingRepository.findActiveDepartureIds(userId, departureIds, { session })),
        ];
        if (taken.length > 0) throw bookingExists();

        for (const line of lines) {
          if (!(await departureRepository.hold(line.departureId, line.quantity, { session, now }))) throw notEnoughSeats(line);
        }

        const rules = await hostsAndRules(lines.map((line) => line.experienceId), session);
        const created = await reservationRepository.create(
          {
            orderId,
            userId,
            state: "held",
            expiresAt: expires,
            totalCents,
            totalItems: lines.reduce((sum, line) => sum + line.quantity, 0),
            lines: lines.map((line) => ({
              departureId: line.departureId,
              experienceId: line.experienceId,
              hostUserId: rules.get(String(line.experienceId))?.hostUserId,
              seats: line.quantity,
              unitPriceCents: toCents(line.price),
              subtotalCents: toCents(line.price) * line.quantity,
              experienceTitle: line.experience.title,
              experienceSlug: line.experience.slug,
              coverImage: line.experience.coverImage ? { url: line.experience.coverImage.url, alt: line.experience.coverImage.alt ?? "" } : null,
              departureSku: line.departure.sku,
              startAt: line.departure.startAt,
              endAt: line.departure.endAt,
              requiresDocument: rules.get(String(line.experienceId))?.requiresDocument ?? true,
            })),
          },
          { session }
        );

        await cartItemRepository.deleteByCart(cart._id, { session });
        await cartRepository.saveTotals(cart._id, { totalItems: 0, total: 0 }, { session });
        return { created: true, reservation: presentReservation(created) };
      });
    } catch (error) {
      // Dos llamadas con el mismo orderId de usuarios distintos (o sin carrito que las ponga en fila):
      // el índice único deja entrar a una. La otra devuelve la que ha quedado
      if (error?.code !== 11000 || error.keyPattern?.orderId === undefined) throw error;
      const existing = await reservationRepository.findByOrderId(orderId);
      if (String(existing.userId) !== String(userId)) throw orderIdTaken();
      return { created: false, reservation: presentReservation(existing) };
    }
  },

  /**
   * Las plazas de un pedido ya cobrado pasan a ser suyas. Repetida, no hace nada (200 igual).
   *   held                     book: las apartadas pasan a pagadas
   *   released y late          pagó tarde: bookLate si todavía caben; si no, 409 SEATS_GONE (pagos reembolsa)
   *   released sin late, o que ya estuvo pagada (reembolsada)   409 RESERVATION_RELEASED
   */
  async confirm(orderId, { late = false } = {}, now = new Date()) {
    return withTransaction(async (session) => {
      const reservation = await reservationRepository.lock(orderId, { session });
      if (!reservation) throw reservationNotFound();
      if (reservation.state === "confirmed" || reservation.state === "partially_released") return presentReservation(reservation);

      if (reservation.state === "held") {
        for (const line of reservation.lines) {
          if (!(await departureRepository.book(line.departureId, line.seats, { session }))) {
            throw new Error(`Reservation ${orderId} has no held seats in departure ${line.departureId}`);
          }
        }
      } else {
        if (!late || reservation.confirmedAt) throw reservationReleased();
        for (const line of reservation.lines) {
          if (!(await departureRepository.bookLate(line.departureId, line.seats, { session, now }))) throw seatsGone();
        }
      }

      const confirmed = await reservationRepository.updateByOrderId(
        orderId,
        { state: "confirmed", confirmedAt: now, releasedAt: null, releaseReason: null },
        { session }
      );
      return presentReservation(confirmed);
    });
  },

  /**
   * Devuelve plazas a la salida. Siempre idempotente:
   *   sin lines   todas las que ocupa (apartadas o pagadas). Ya released: no hace nada
   *   con lines   solo esas, de una reserva pagada (reembolso de entradas sueltas). releaseId dice
   *               qué reembolso es: el mismo otra vez no suelta nada más
   */
  async release(orderId, { reason, releaseId, lines }, now = new Date()) {
    return withTransaction(async (session) => {
      const reservation = await reservationRepository.lock(orderId, { session });
      if (!reservation) throw reservationNotFound();

      if (!lines) {
        if (reservation.state === "released") return presentReservation(reservation);
        const released = await giveBack(reservation, session);
        const saved = await reservationRepository.updateByOrderId(
          orderId,
          { state: "released", lines: released, releasedAt: now, releaseReason: reason },
          { session }
        );
        return presentReservation(saved);
      }

      if (reservation.releases.some((applied) => applied.releaseId === releaseId)) return presentReservation(reservation);
      if (reservation.state !== "confirmed" && reservation.state !== "partially_released") throw notConfirmed();

      // Las plazas por salida (por si la misma llega en dos líneas)
      const wanted = new Map();
      for (const line of lines) wanted.set(line.departureId, (wanted.get(line.departureId) ?? 0) + line.seats);

      const updated = reservation.lines.map((line) => ({ ...line }));
      for (const [departureId, seats] of wanted) {
        const line = updated.find((candidate) => String(candidate.departureId) === departureId);
        if (!line || seats > remaining(line)) throw releaseExceedsSeats(departureId);
        if (!(await departureRepository.unbook(line.departureId, seats, { session }))) {
          throw new Error(`Reservation ${orderId} has no booked seats in departure ${departureId}`);
        }
        line.releasedSeats = (line.releasedSeats ?? 0) + seats;
      }

      const all = updated.every((line) => remaining(line) === 0);
      const saved = await reservationRepository.updateByOrderId(
        orderId,
        {
          lines: updated,
          state: all ? "released" : "partially_released",
          ...(all && { releasedAt: now, releaseReason: reason }),
          $push: { releases: { releaseId, reason, lines: [...wanted].map(([departureId, seats]) => ({ departureId, seats })), at: now } },
        },
        { session }
      );
      return presentReservation(saved);
    });
  },

  /**
   * La red de seguridad: las reservas held cuyo expiresAt pasó hace más de RESERVATION_GRACE_MINUTES
   * sueltan sus plazas (releaseReason expired). Es por si pagos se cae a mitad de un checkout o no
   * puede avisar: el margen deja terminar a un pedido que se está confirmando justo en el límite.
   * Cada una en su transacción. La lanza server.js cada minuto. Devuelve cuántas ha soltado.
   */
  async releaseStale(now = new Date()) {
    const { graceMinutes } = internalConfigFrom();
    const before = new Date(now.getTime() - graceMinutes * 60 * 1000);
    let released = 0;
    for (const orderId of await reservationRepository.findStaleOrderIds(before)) {
      const done = await withTransaction(async (session) => {
        const reservation = await reservationRepository.lock(orderId, { session });
        // Mientras tanto, pagos la ha confirmado o soltado
        if (!reservation || reservation.state !== "held" || reservation.expiresAt >= before) return false;
        const lines = await giveBack(reservation, session);
        await reservationRepository.updateByOrderId(orderId, { state: "released", lines, releasedAt: now, releaseReason: "expired" }, { session });
        return true;
      });
      if (done) released++;
    }
    return { released };
  },
};
