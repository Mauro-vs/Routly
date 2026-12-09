import mongoose from "mongoose";

// Cuánto se recuerda un evento: Stripe reintenta un webhook durante 3 días, así que 30 sobran
export const STRIPE_EVENT_TTL_MS = 30 * 24 * 60 * 60 * 1000;

/**
 * Un evento de Stripe ya tratado por el webhook (POST /api/payments/webhook). Stripe puede mandar el
 * mismo evento más de una vez: el índice único de eventId hace que solo se trate la primera. Se
 * guarda en la misma transacción que el cambio que provoca (orderService.markPaid o el estado del
 * pago): o se guardan los dos o ninguno, y si falla Stripe lo vuelve a mandar.
 *
 * Sin soft delete: es un registro técnico que caduca solo.
 */
const stripeEventSchema = new mongoose.Schema(
  {
    // evt_...: el id que pone Stripe
    eventId: { type: String, required: true },
    type: { type: String, required: true },
    // El PaymentIntent del evento, para buscar en el log qué pasó con un pago
    paymentIntentId: { type: String },
    processedAt: { type: Date, required: true },
    expiresAt: { type: Date, required: true },
  },
  { collection: "stripe_events" }
);

stripeEventSchema.index({ eventId: 1 }, { unique: true });
// TTL: MongoDB lo borra cuando llega su expiresAt
stripeEventSchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const StripeEvent = mongoose.model("StripeEvent", stripeEventSchema);
