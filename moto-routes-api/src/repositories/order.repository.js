import { Order } from "../models/order.model.js";

// Hasta la fase 4 de pagos, la colección orders la comparten dos servicios: los pedidos del
// servicio de pagos (moto-routes-payment) llevan siempre stockState y los de la API nunca. La API
// solo ve y toca los suyos. FASE 4: quitar este filtro junto con todo lo de pedidos de la API
export const API_ORDERS = Object.freeze({ stockState: { $exists: false } });

// Solo consultas: las reglas de los pedidos irán en services/order.service.js. Cada función acepta
// { session } para ir dentro de la transacción del service (utils/transaction.js)
export const orderRepository = {
  async create(data, { session } = {}) {
    const [order] = await Order.create([data], { session });
    return order.toObject();
  },

  findById(id, { session } = {}) {
    return Order.findOne({ _id: id, ...API_ORDERS }, null, { session }).lean();
  },

  // El pedido de ese usuario, o null (el de otro tampoco se encuentra: no se confirma que exista)
  findByIdForUser(id, userId, { session } = {}) {
    return Order.findOne({ _id: id, userId, ...API_ORDERS }, null, { session }).lean();
  },

  // Mis pedidos, del más reciente al más antiguo
  findByUser(userId, { skip = 0, limit = 0 } = {}) {
    return Order.find({ userId, ...API_ORDERS }).sort({ createdAt: -1 }).skip(skip).limit(limit).lean();
  },

  countByUser(userId) {
    return Order.countDocuments({ userId, ...API_ORDERS });
  },

  // Los pedidos sin pagar que ya han caducado: los que tiene que soltar el barrido
  findExpiredIds(now = new Date()) {
    return Order.distinct("_id", { state: "pending", expiresAt: { $lt: now }, ...API_ORDERS });
  },

  /**
   * El bloqueo pesimista de un pedido, como cartRepository.lock: la primera operación de cada
   * transacción que cambia su estado (pagarlo, caducarlo, cancelarlo). Así la confirmación de la
   * web, el webhook y el barrido nunca lo cambian a la vez: van uno detrás de otro. null si no existe.
   */
  lock(id, { session }) {
    return Order.findOneAndUpdate({ _id: id, ...API_ORDERS }, { $inc: { lockVersion: 1 } }, { session, returnDocument: "after" }).lean();
  },

  updateById(id, data, { session } = {}) {
    return Order.findOneAndUpdate({ _id: id, ...API_ORDERS }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },
};
