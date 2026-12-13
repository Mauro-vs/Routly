import { OWN_ORDERS, Order } from "../models/order.model.js";

// Los pedidos de este servicio. TODAS las consultas llevan OWN_ORDERS: un pedido viejo de la API sin
// migrar (scripts/migrate-payments.mjs) no es de aquí (models/order.model.js).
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
   * a cualquier otra transacción que lo toque. El barrido, cancelar, pagar y reembolsar van así uno
   * detrás de otro. null si no existe.
   */
  lock(id, { session }) {
    return Order.findOneAndUpdate({ _id: id, ...OWN_ORDERS }, { $inc: { lockVersion: 1 } }, { session, returnDocument: "after" }).lean();
  },

  updateById(id, data, { session } = {}) {
    return Order.findOneAndUpdate({ _id: id, ...OWN_ORDERS }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Las ventas del panel (services/sales.service.js): el filtro ya hecho, de la más reciente a la más antigua
  findForSales(filter, { skip = 0, limit = 20 } = {}) {
    return Order.find({ ...filter, ...OWN_ORDERS }).sort({ createdAt: -1, _id: -1 }).skip(skip).limit(limit).lean();
  },

  countForSales(filter) {
    return Order.countDocuments({ ...filter, ...OWN_ORDERS });
  },

  /**
   * Las cifras de las ventas: los pedidos cobrados (paid o refunded) con paidAt en el rango, en
   * total y por día (en timezone). Los importes en céntimos.
   */
  async salesFigures(paidAt, { timezone }) {
    const match = { ...OWN_ORDERS, state: { $in: ["paid", "refunded"] }, ...(paidAt && { paidAt }) };
    const [result] = await Order.aggregate([
      { $match: match },
      {
        $facet: {
          totals: [
            {
              $group: {
                _id: null,
                orders: { $sum: 1 },
                grossCents: { $sum: "$totalCents" },
                refundedCents: { $sum: "$refundedCents" },
                tickets: { $sum: "$totalItems" },
                refundedOrders: { $sum: { $cond: [{ $gt: ["$refundedCents", 0] }, 1, 0] } },
              },
            },
          ],
          byDay: [
            {
              $group: {
                _id: { $dateToString: { format: "%Y-%m-%d", date: "$paidAt", timezone } },
                orders: { $sum: 1 },
                grossCents: { $sum: "$totalCents" },
                refundedCents: { $sum: "$refundedCents" },
              },
            },
            { $sort: { _id: 1 } },
          ],
        },
      },
    ]);
    return result;
  },

  // Cuántos pedidos hay en cada estado (con el mismo filtro de fechas por createdAt)
  async countByState(createdAt) {
    const rows = await Order.aggregate([{ $match: { ...OWN_ORDERS, ...(createdAt && { createdAt }) } }, { $group: { _id: "$state", count: { $sum: 1 } } }]);
    return Object.fromEntries(rows.map((row) => [row._id, row.count]));
  },

  // Cambia stockState solo si sigue en el que se espera (el barrido y una cancelación a la vez)
  setStockState(id, from, to) {
    return Order.findOneAndUpdate({ _id: id, stockState: from }, { stockState: to }, { returnDocument: "after" }).lean();
  },
};
