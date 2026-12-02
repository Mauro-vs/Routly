import mongoose from "mongoose";

// Cuánto dura una clave: pasado ese tiempo MongoDB la borra sola (índice TTL en expiresAt)
export const IDEMPOTENCY_TTL_MS = 24 * 60 * 60 * 1000;
// Cuánto tiempo es de la petición que la está procesando. Si esa petición muere a medias, pasado
// este tiempo otra con la misma clave la puede retomar
export const IDEMPOTENCY_LOCK_MS = 30 * 1000;

// processing: una petición la está procesando. completed: hecha, con su respuesta guardada
export const IDEMPOTENCY_STATES = Object.freeze(["processing", "completed"]);

/**
 * Una Idempotency-Key ya usada (middlewares/idempotency.js). Guarda qué petición era (método, ruta
 * y un hash del body) y, cuando termina bien, su respuesta, para devolverla igual si la misma
 * petición llega otra vez. La respuesta se guarda en la misma transacción que el cambio del
 * carrito (cartService.addItem): o se guardan las dos cosas o ninguna.
 *
 * Sin soft delete ni slug: es un registro técnico que caduca solo.
 */
const idempotencyKeySchema = new mongoose.Schema(
  {
    // La cabecera Idempotency-Key: un UUID v4 que inventa el cliente
    key: { type: String, required: true },
    // Es de un usuario: la misma clave de otro usuario es otra clave
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    method: { type: String, required: true },
    path: { type: String, required: true },
    // SHA-256 del body: la misma clave con otro body es un error (422)
    requestHash: { type: String, required: true },
    state: { type: String, enum: IDEMPOTENCY_STATES, default: "processing" },
    lockedUntil: { type: Date },
    responseStatus: { type: Number },
    responseBody: { type: mongoose.Schema.Types.Mixed },
    expiresAt: { type: Date, required: true },
  },
  { timestamps: true, collection: "idempotency_keys" }
);

// Una clave por usuario: si dos peticiones la reservan a la vez, la segunda choca con este índice
idempotencyKeySchema.index({ userId: 1, key: 1 }, { unique: true });
// TTL: MongoDB borra la clave cuando llega su expiresAt (lo revisa cada minuto)
idempotencyKeySchema.index({ expiresAt: 1 }, { expireAfterSeconds: 0 });

export const IdempotencyKey = mongoose.model("IdempotencyKey", idempotencyKeySchema);
