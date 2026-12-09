import { ACTIVE_BOOKING_STATES, Booking } from "../models/booking.model.js";

const withExperience = (query) => query.populate("experience", "title slug").populate("departure", "slug sku startAt endAt state");

// Las reservas. Se crean con su pedido (una por línea) y cambian de estado todas a la vez con él
export const bookingRepository = {
  async createMany(bookings, { session } = {}) {
    const created = await Booking.create(bookings, { session, ordered: true });
    return created.map((booking) => booking.toObject());
  },

  findByOrder(orderId, { session } = {}) {
    return Booking.find({ orderId }, null, { session }).lean();
  },

  // Las reservas de un usuario, con su experiencia y su salida para pintarlas
  findByUser(userId, filter = {}) {
    return withExperience(Booking.find({ userId, ...filter }).sort({ createdAt: -1 })).lean();
  },

  // Las salidas de esa lista en las que el usuario ya tiene una reserva activa (sin pagar o pagada)
  findActiveDepartureIds(userId, departureIds, { session } = {}) {
    return Booking.distinct(
      "departureId",
      { userId, departureId: { $in: departureIds }, state: { $in: [...ACTIVE_BOOKING_STATES] } },
      { session }
    );
  },

  // El listado del panel (utils/listQuery.js): con quién reservó, su experiencia y su salida
  findAll(filter = {}, { sort = { createdAt: -1 }, skip = 0, limit = 0 } = {}) {
    return withExperience(Booking.find(filter).sort(sort).skip(skip).limit(limit))
      .populate("user", "name email")
      .lean();
  },

  count(filter = {}) {
    return Booking.countDocuments(filter);
  },

  // Si una salida tiene reservas que ocupan plaza: entonces no se puede eliminar ni desactivar
  hasActiveForDeparture(departureId) {
    return Booking.exists({ departureId, state: { $in: [...ACTIVE_BOOKING_STATES] } });
  },

  // Cambia el estado de todas las reservas de un pedido que estén en el estado "from"
  updateStateByOrder(orderId, from, data, { session } = {}) {
    return Booking.updateMany({ orderId, state: from }, data, { session, runValidators: true });
  },
};
