import { createHash } from "node:crypto";
import { idempotencyKeyRepository } from "../repositories/idempotencyKey.repository.js";
import { conflict, createError, fieldError, withCode } from "../utils/errors.js";

// Un UUID v4, como el que da crypto.randomUUID() en el navegador
const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const inProgress = () => withCode(conflict("A request with this Idempotency-Key is still in progress"), "IDEMPOTENCY_IN_PROGRESS");
const reused = () => withCode(createError("Idempotency-Key was already used with a different request", 422), "IDEMPOTENCY_KEY_REUSED");

// El body en JSON con las claves ordenadas: { a, b } y { b, a } son la misma petición
function canonical(value) {
  if (Array.isArray(value)) return value.map(canonical);
  if (value && typeof value === "object") {
    return Object.fromEntries(Object.keys(value).sort().map((key) => [key, canonical(value[key])]));
  }
  return value;
}
const hashOf = (body) => createHash("sha256").update(JSON.stringify(canonical(body ?? {}))).digest("hex");

/**
 * Idempotencia con la cabecera Idempotency-Key: la misma petición repetida (doble clic, la red
 * corta la respuesta y se reintenta) se aplica una sola vez. Va en la ruta, después de
 * authenticate y validate:
 *
 *   router.post("/items", authenticate, validate(...), idempotency(), cartController.addItem);
 *
 *   sin cabecera                     next(): todo como siempre
 *   no es un UUID v4                 400
 *   clave nueva                      se reserva (processing) y sigue; el service guarda la
 *                                    respuesta en su transacción (idempotencyKeyRepository.complete)
 *   ya hecha, misma petición         la respuesta guardada, igual, con Idempotent-Replayed: true
 *   ya usada con otra petición       422 IDEMPOTENCY_KEY_REUSED
 *   otra petición la está usando     409 IDEMPOTENCY_IN_PROGRESS, con Retry-After: 1
 *   su petición murió a medias       se retoma y sigue
 *
 * Si la petición acaba en error, errorHandler llama a req.idempotency.release() antes de
 * responder: la clave queda libre y el cliente puede reintentar con la misma.
 */
export function idempotency() {
  return async (req, res, next) => {
    const key = req.get("Idempotency-Key");
    if (key === undefined) return next();
    if (!UUID_V4.test(key)) throw fieldError("Idempotency-Key", "Idempotency-Key must be a UUID v4");

    const userId = req.user.id;
    const request = { method: req.method, path: req.baseUrl + req.path, requestHash: hashOf(req.body) };
    const now = new Date();

    let record = await idempotencyKeyRepository.find(userId, key);
    if (!record) {
      try {
        return proceed(req, next, await idempotencyKeyRepository.reserve({ userId, key, ...request }, now));
      } catch (error) {
        // Otra petición con la misma clave la acaba de reservar: se sigue con la suya
        if (error?.code !== 11000) throw error;
        record = await idempotencyKeyRepository.find(userId, key);
      }
    }
    if (!record) throw inProgress();

    if (record.method !== request.method || record.path !== request.path || record.requestHash !== request.requestHash) {
      throw reused();
    }
    if (record.state === "completed") {
      res.set("Idempotent-Replayed", "true");
      return res.status(record.responseStatus).json(record.responseBody);
    }
    const taken = record.lockedUntil <= now && (await idempotencyKeyRepository.takeOver(record._id, now));
    if (!taken) {
      res.set("Retry-After", "1");
      throw inProgress();
    }
    return proceed(req, next, taken);
  };
}

// La clave es de esta petición: el service la completa y, si algo falla, errorHandler la suelta
function proceed(req, next, record) {
  req.idempotency = {
    id: record._id,
    release: () => idempotencyKeyRepository.release(record._id),
  };
  next();
}
