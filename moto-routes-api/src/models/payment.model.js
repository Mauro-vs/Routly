import mongoose from "mongoose";
import { CART_CURRENCY } from "./cart.model.js";
import { integer } from "./validators.js";

//   pending     esperando a que el rider pague
//   processing  Stripe lo está procesando (algunos bancos tardan)
//   paid        cobrado
//   failed      Stripe lo rechazó; mientras el pedido siga pending, se puede probar otra tarjeta
//   cancelled   el pedido caducó o se canceló sin pagar
//   refunded    cobrado tarde, cuando las plazas ya no estaban: se devolvió el dinero
export const PAYMENT_STATES = Object.freeze(["pending", "processing", "paid", "failed", "cancelled", "refunded"]);

export const PAYMENT_PROVIDERS = Object.freeze(["stripe"]);

/**
 * El pago de un pedido (uno por pedido). Stripe es solo la pasarela: el importe sale del pedido y
 * el estado lo decide la API después de preguntar a Stripe.
 */
const paymentSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, immutable: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    provider: { type: String, enum: PAYMENT_PROVIDERS, default: "stripe", immutable: true },
    state: { type: String, enum: PAYMENT_STATES, default: "pending" },
    // Copia del pedido: lo que se pide a Stripe
    amountCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    currency: { type: String, enum: [CART_CURRENCY], default: CART_CURRENCY, immutable: true },
    // El PaymentIntent de Stripe (uno por pedido) y el último estado que dio
    stripePaymentIntentId: { type: String },
    stripeStatus: { type: String },
    // El mensaje de Stripe del último intento fallido
    lastError: { type: String },
    // El reembolso, si lo hubo
    refundId: { type: String },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true }
);

// Un pago por pedido
paymentSchema.index({ orderId: 1 }, { unique: true });
// Un PaymentIntent nunca es de dos pagos (solo cuenta cuando ya lo tiene)
paymentSchema.index(
  { stripePaymentIntentId: 1 },
  { unique: true, partialFilterExpression: { stripePaymentIntentId: { $type: "string" } } }
);

export const Payment = mongoose.model("Payment", paymentSchema);
