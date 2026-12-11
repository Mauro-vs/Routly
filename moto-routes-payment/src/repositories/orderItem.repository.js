import { OrderItem } from "../models/orderItem.model.js";

export const orderItemRepository = {
  createMany(items, { session }) {
    return OrderItem.insertMany(items, { session });
  },

  findByOrder(orderId, { session } = {}) {
    return OrderItem.find({ orderId }, null, { session }).sort({ startAt: 1, _id: 1 }).lean();
  },

  findByOrders(orderIds) {
    return OrderItem.find({ orderId: { $in: orderIds } }).sort({ startAt: 1, _id: 1 }).lean();
  },

  findByIds(ids) {
    return OrderItem.find({ _id: { $in: ids } }).lean();
  },

  // La foto de cada salida (título, sku...) de la primera línea que la vendió
  async snapshotsByDeparture(departureIds) {
    const items = await OrderItem.find({ departureId: { $in: departureIds } })
      .sort({ createdAt: 1 })
      .select("departureId experienceId experienceTitle experienceSlug departureSku coverImage startAt endAt")
      .lean();
    const byDeparture = new Map();
    for (const item of items) if (!byDeparture.has(String(item.departureId))) byDeparture.set(String(item.departureId), item);
    return byDeparture;
  },
};
