import { Order } from "../models/order.model.js";

// Solo consultas: las reglas de los pedidos irán en services/order.service.js. Cada función acepta
// { session } para ir dentro de la transacción del service (utils/transaction.js)
export const orderRepository = {
  async create(data, { session } = {}) {
    const [order] = await Order.create([data], { session });
    return order.toObject();
  },

  findById(id, { session } = {}) {
    return Order.findById(id, null, { session }).lean();
  },

  // El pedido de ese usuario, o null (el de otro tampoco se encuentra: no se confirma que exista)
  findByIdForUser(id, userId, { session } = {}) {
    return Order.findOne({ _id: id, userId }, null, { session }).lean();
  },

  // Mis pedidos, del más reciente al más antiguo
  findByUser(userId, { skip = 0, limit = 0 } = {}) {
    return Order.find({ userId }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
  },

  countByUser(userId) {
    return Order.countDocuments({ userId });
  },

  // Los pedidos sin pagar que ya han caducado: los que tiene que soltar el barrido
  findExpiredIds(now = new Date()) {
    return Order.distinct("_id", { state: "pending", expiresAt: { $lt: now } });
  },

  /**
   * El bloqueo pesimista de un pedido, como cartRepository.lock: la primera operación de cada
   * transacción que cambia su estado (pagarlo, caducarlo, cancelarlo). Así la confirmación de la
   * web, el webhook y el barrido nunca lo cambian a la vez: van uno detrás de otro. null si no existe.
   */
  lock(id, { session }) {
    return Order.findOneAndUpdate({ _id: id }, { $inc: { lockVersion: 1 } }, { session, returnDocument: "after" }).lean();
  },

  updateById(id, data, { session } = {}) {
    return Order.findOneAndUpdate({ _id: id }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },
};
