import { OWN_ORDERS, Order } from "../models/order.model.js";

// Los pedidos de este servicio. TODAS las consultas llevan OWN_ORDERS: hasta la fase 4 la colección
// orders tiene también los pedidos viejos de la API, y esos no son de aquí (models/order.model.js).
// Cada función acepta { session } para ir dentro de la transacción del service
export const orderRepository = {
  async create(data, { session }) {
    const [order] = await Order.create([data], { session });
    return order.toObject();
  },

  findById(id, { session } = {}) {
    return Order.findOne({ _id: id, ...OWN_ORDERS }, null, { session }).lean();
  },

  // El de ese usuario, o null (el de otro tampoco se encuentra: no se confirma que exista)
  findByIdForUser(id, userId) {
    return Order.findOne({ _id: id, userId, ...OWN_ORDERS }).lean();
  },

  findByUser(userId, { skip = 0, limit = 10 } = {}) {
    return Order.find({ userId, ...OWN_ORDERS }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean();
  },

  countByUser(userId) {
    return Order.countDocuments({ userId, ...OWN_ORDERS });
  },

  // Los pending con el plazo pasado: los que caduca el barrido
  findExpiredIds(now) {
    return Order.distinct("_id", { state: "pending", expiresAt: { $lt: now }, ...OWN_ORDERS });
  },

  // Los que tienen que soltar plazas y la API no respondió: los reintenta el barrido
  findReleasePending() {
    return Order.find({ stockState: "release_pending" }).select("_id stockReleaseReason").lean();
  },

  /**
   * El bloqueo de un pedido dentro de una transacción: una escritura (lockVersion) que hace esperar
   * a cualquier otra transacción que lo toque. El barrido, cancelar y (fase 4) pagar van así uno
   * detrás de otro. null si no existe.
   */
  lock(id, { session }) {
    return Order.findOneAndUpdate({ _id: id, ...OWN_ORDERS }, { $inc: { lockVersion: 1 } }, { session, returnDocument: "after" }).lean();
  },

  updateById(id, data, { session } = {}) {
    return Order.findOneAndUpdate({ _id: id, ...OWN_ORDERS }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Cambia stockState solo si sigue en el que se espera (el barrido y una cancelación a la vez)
  setStockState(id, from, to) {
    return Order.findOneAndUpdate({ _id: id, stockState: from }, { stockState: to }, { returnDocument: "after" }).lean();
  },
};
