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
};
