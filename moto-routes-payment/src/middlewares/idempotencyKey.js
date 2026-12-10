import { fieldError } from "../utils/errors.js";

// Un UUID v4, como el que da crypto.randomUUID() en el navegador (lo mismo que pide la API)
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

/**
 * La Idempotency-Key, obligatoria donde se pone (el checkout): sin ella o sin forma de UUID v4, 400.
 * La deja en req.idempotencyKey; qué se hace con ella lo decide el service (checkout_requests).
 */
export function requireIdempotencyKey(req, res, next) {
  const key = req.get("Idempotency-Key");
  if (key === undefined) throw fieldError("Idempotency-Key", "Idempotency-Key is required");
  if (!UUID_V4.test(key)) throw fieldError("Idempotency-Key", "Idempotency-Key must be a UUID v4");
  req.idempotencyKey = key.toLowerCase();
  next();
}
