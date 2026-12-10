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

  findByPaymentIntent(paymentIntentId) {
    return Payment.findOne({ stripePaymentIntentId: paymentIntentId }).lean();
  },

  updateByOrder(orderId, changes, { session } = {}) {
    return Payment.findOneAndUpdate({ orderId }, changes, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Solo si no está cobrado: processing o failed nunca pisan un paid
  updateUnpaid(orderId, changes, { session } = {}) {
    return Payment.updateOne({ orderId, state: { $in: [...UNPAID_PAYMENT_STATES] } }, changes, { session, runValidators: true });
  },

  // Guarda el PaymentIntent del pedido, solo si aún no tenía (dos a la vez: Stripe dio el mismo)
  setPaymentIntent(orderId, paymentIntentId) {
    return Payment.updateOne({ orderId, stripePaymentIntentId: { $exists: false } }, { stripePaymentIntentId: paymentIntentId });
  },

  // Añade un reembolso, solo si no estaba ya (el mismo reembolso dos veces a la vez). true si lo añade
  async addRefund(orderId, refund, { state, session }) {
    const { modifiedCount } = await Payment.updateOne(
      { orderId, "refunds.refundId": { $ne: refund.refundId } },
      { $push: { refunds: refund }, $set: { state } },
      { session, runValidators: true }
    );
    return modifiedCount === 1;
  },

  // Los pagos con reembolsos cuyas plazas no se han soltado en la API
  findPendingStockReleases() {
    return Payment.find({ refunds: { $elemMatch: { stockReleased: false } } }).select("orderId refunds").lean();
  },

  markRefundReleased(orderId, refundId) {
    return Payment.updateOne({ orderId, "refunds.refundId": refundId }, { $set: { "refunds.$.stockReleased": true } });
  },

  // Un pedido que caduca o se cancela sin pagar: su pago, si no se cobró, se cancela
  cancelUnpaid(orderId, { session } = {}) {
    return Payment.updateOne({ orderId, state: { $in: [...UNPAID_PAYMENT_STATES] } }, { state: "cancelled" }, { session });
  },
};
