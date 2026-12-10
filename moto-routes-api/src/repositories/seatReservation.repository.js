import { ACTIVE_RESERVATION_STATES, SeatReservation } from "../models/seatReservation.model.js";

// Las plazas apartadas o pagadas de los pedidos del servicio de pagos (models/seatReservation.model.js)
export const reservationRepository = {
  findByOrderId(orderId, { session } = {}) {
    return SeatReservation.findOne({ orderId }).session(session ?? null).lean();
  },

  /**
   * Bloquea la reserva de un pedido dentro de una transacción, como cartRepository.lock: una
   * escritura (lockVersion) hace que otra transacción que la toque espere o se repita. Así un
   * confirm y un release a la vez van uno detrás de otro. null si no existe.
   */
  lock(orderId, { session }) {
    return SeatReservation.findOneAndUpdate({ orderId }, { $inc: { lockVersion: 1 } }, { session, returnDocument: "after" }).lean();
  },

  async create(data, { session }) {
    const [created] = await SeatReservation.create([data], { session });
    return created.toObject();
  },

  updateByOrderId(orderId, data, { session }) {
    return SeatReservation.findOneAndUpdate({ orderId }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Las salidas de esa lista en las que el usuario ya tiene plazas apartadas o pagadas
  async findActiveDepartureIds(userId, departureIds, { session } = {}) {
    const reservations = await SeatReservation.find(
      { userId, state: { $in: [...ACTIVE_RESERVATION_STATES] }, "lines.departureId": { $in: departureIds } },
      { lines: 1 }
    )
      .session(session ?? null)
      .lean();
    const wanted = new Set(departureIds.map(String));
    return reservations.flatMap((reservation) =>
      reservation.lines.filter((line) => wanted.has(String(line.departureId)) && line.seats > line.releasedSeats).map((line) => line.departureId)
    );
  },

  // Si alguna reserva ocupa todavía plazas de esa salida (DEPARTURE_HAS_BOOKINGS)
  async hasActiveForDeparture(departureId) {
    const reservations = await SeatReservation.find(
      { state: { $in: [...ACTIVE_RESERVATION_STATES] }, "lines.departureId": departureId },
      { lines: 1 }
    ).lean();
    return reservations.some((reservation) =>
      reservation.lines.some((line) => String(line.departureId) === String(departureId) && line.seats > line.releasedSeats)
    );
  },

  // Las held cuyo plazo (más el margen) ya ha pasado: las que suelta la red de seguridad
  findStaleOrderIds(before) {
    return SeatReservation.distinct("orderId", { state: "held", expiresAt: { $lt: before } });
  },

  // Para check:integrity: las que ocupan plaza
  findActive() {
    return SeatReservation.find({ state: { $in: [...ACTIVE_RESERVATION_STATES] } }).lean();
  },
};
