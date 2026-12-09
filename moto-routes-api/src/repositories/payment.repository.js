import { Payment } from "../models/payment.model.js";

// El pago de cada pedido (uno por pedido). Las reglas irán en los services de pedidos y pagos
export const paymentRepository = {
  async create(data, { session } = {}) {
    const [payment] = await Payment.create([data], { session });
    return payment.toObject();
  },

  findByOrder(orderId, { session } = {}) {
    return Payment.findOne({ orderId }, null, { session }).lean();
  },

  findByPaymentIntent(stripePaymentIntentId, { session } = {}) {
    return Payment.findOne({ stripePaymentIntentId }, null, { session }).lean();
  },

  updateByOrder(orderId, data, { session } = {}) {
    return Payment.findOneAndUpdate({ orderId }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Cambia un pago que aún no está cobrado (processing, failed): uno ya pagado, cancelado o
  // reembolsado no se toca aunque llegue tarde un aviso de Stripe
  updateUnpaid(orderId, data, { session } = {}) {
    return Payment.updateOne({ orderId, state: { $in: ["pending", "processing", "failed"] } }, data, { session, runValidators: true });
  },

  // Guarda el PaymentIntent solo si el pago aún no tenía uno: si dos peticiones lo crean a la vez,
  // la segunda no pisa a la primera. Devuelve el pago tal como queda
  async setPaymentIntent(orderId, stripePaymentIntentId, { session } = {}) {
    const updated = await Payment.findOneAndUpdate(
      { orderId, stripePaymentIntentId: { $exists: false } },
      { stripePaymentIntentId },
      { session, returnDocument: "after" }
    ).lean();
    return updated ?? Payment.findOne({ orderId }, null, { session }).lean();
  },
};
