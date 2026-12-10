import mongoose from "mongoose";
import { ORDER_CURRENCY } from "./order.model.js";

const integer = { validator: Number.isInteger, message: "{PATH} must be an integer" };

/*
 * El pago de un pedido (uno por pedido). Stripe es solo la pasarela: el importe sale del
 * pedido y el estado lo decide este servicio después de preguntar a Stripe.
 *
 *   pending ──▶ processing ──▶ paid ──▶ refunded | partially_refunded
 *      └───────────┴──▶ failed (otra tarjeta mientras el pedido siga pending) | cancelled
 *
 * Colección payments (con los pagos viejos de la API, migrados). Los índices son los mismos que tenía
 * la API, así que la colección que ya existía no cambia.
 */
export const PAYMENT_STATES = Object.freeze(["pending", "processing", "paid", "failed", "cancelled", "refunded", "partially_refunded"]);
// Los que se cancelan si el pedido caduca o se cancela sin pagar
export const UNPAID_PAYMENT_STATES = Object.freeze(["pending", "processing", "failed"]);

const refundSchema = new mongoose.Schema(
  {
    refundId: { type: String, required: true },
    amountCents: { type: Number, required: true, min: 1, validate: integer },
    ticketIds: [{ type: mongoose.Schema.Types.ObjectId }],
    reason: { type: String },
    // Las plazas que suelta en la API (por salida) y si ya lo ha hecho: si la API no respondió, el
    // barrido lo reintenta con el mismo releaseId (el id del reembolso)
    lines: [{ _id: false, departureId: { type: mongoose.Schema.Types.ObjectId, required: true }, seats: { type: Number, required: true } }],
    stockReleased: { type: Boolean, default: false },
    createdAt: { type: Date, required: true },
  },
  { _id: false }
);

const paymentSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    provider: { type: String, enum: ["stripe"], default: "stripe", immutable: true },
    state: { type: String, enum: PAYMENT_STATES, default: "pending" },
    amountCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    currency: { type: String, enum: [ORDER_CURRENCY], default: ORDER_CURRENCY, immutable: true },
    stripePaymentIntentId: { type: String },
    stripeStatus: { type: String },
    lastError: { type: String },
    // El reembolso automático de un pago tardío sin plazas (uno por pedido)
    refundId: { type: String },
    refunds: { type: [refundSchema], default: [] },
    paidAt: { type: Date, default: null },
  },
  { timestamps: true, collection: "payments" }
);

// Iguales que los de la API (mismo nombre y opciones: no chocan)
paymentSchema.index({ orderId: 1 }, { unique: true });
paymentSchema.index(
  { stripePaymentIntentId: 1 },
  { unique: true, partialFilterExpression: { stripePaymentIntentId: { $type: "string" } } }
);

export const Payment = mongoose.model("Payment", paymentSchema);
