import { Payment, UNPAID_PAYMENT_STATES } from "../models/payment.model.js";

export const paymentRepository = {
  async create(data, { session }) {
    const [payment] = await Payment.create([data], { session });
    return payment.toObject();
  },

  findByOrder(orderId, { session } = {}) {
    return Payment.findOne({ orderId }, null, { session }).lean();
  },

  findByOrders(orderIds) {
    return Payment.find({ orderId: { $in: orderIds } }).lean();
  },

  // Un pedido que caduca o se cancela sin pagar: su pago, si no se cobró, se cancela
  cancelUnpaid(orderId, { session }) {
    return Payment.updateOne({ orderId, state: { $in: [...UNPAID_PAYMENT_STATES] } }, { state: "cancelled" }, { session });
  },
};
