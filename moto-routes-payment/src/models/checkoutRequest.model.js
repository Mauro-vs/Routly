import mongoose from "mongoose";

/*
 * La Idempotency-Key de cada checkout: el doble clic, el reintento después de un 503 o la red que
 * corta la respuesta acaban en el mismo pedido. Se guarda clave → orderId ANTES de llamar a la API:
 * así un reintento con la misma clave repite la reserva con el mismo orderId, y la API (idempotente
 * por orderId) devuelve la misma en vez de apartar otra vez.
 *
 *   in_progress  hay orderId, el pedido todavía no está guardado (o la API no respondió)
 *   completed    el pedido está guardado: se devuelve response tal cual (Idempotent-Replayed)
 *
 * Se borran solas a las 24 h (TTL), como las idempotency_keys de la API.
 */
export const CHECKOUT_REQUEST_STATES = Object.freeze(["in_progress", "completed"]);
export const CHECKOUT_REQUEST_TTL_SECONDS = 24 * 60 * 60;

const checkoutRequestSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    key: { type: String, required: true, immutable: true },
    // La huella del body: la misma clave con otra petición es un 422
    requestHash: { type: String, required: true, immutable: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // El plazo del pedido, fijado la primera vez: los reintentos piden a la API el mismo
    expiresAt: { type: Date, required: true, immutable: true },
    state: { type: String, enum: CHECKOUT_REQUEST_STATES, default: "in_progress" },
    response: { type: mongoose.Schema.Types.Mixed, default: null },
  },
  { timestamps: true, collection: "checkout_requests" }
);

checkoutRequestSchema.index({ userId: 1, key: 1 }, { unique: true });
checkoutRequestSchema.index({ createdAt: 1 }, { expireAfterSeconds: CHECKOUT_REQUEST_TTL_SECONDS });

export const CheckoutRequest = mongoose.model("CheckoutRequest", checkoutRequestSchema);
