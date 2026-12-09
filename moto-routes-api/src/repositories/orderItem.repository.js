import { OrderItem } from "../models/orderItem.model.js";

// Las líneas de un pedido. Se crean todas a la vez, con el pedido, y no cambian
export const orderItemRepository = {
  async createMany(items, { session } = {}) {
    const created = await OrderItem.create(items, { session, ordered: true });
    return created.map((item) => item.toObject());
  },

  findByOrder(orderId, { session } = {}) {
    return OrderItem.find({ orderId }, null, { session }).sort({ startAt: 1 }).lean();
  },
};
