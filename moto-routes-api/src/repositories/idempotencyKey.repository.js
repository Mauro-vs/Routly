import { IDEMPOTENCY_LOCK_MS, IDEMPOTENCY_TTL_MS, IdempotencyKey } from "../models/idempotencyKey.model.js";

const lockFrom = (now) => new Date(now.getTime() + IDEMPOTENCY_LOCK_MS);

// Solo consultas: las reglas están en middlewares/idempotency.js
export const idempotencyKeyRepository = {
  find(userId, key) {
    return IdempotencyKey.findOne({ userId, key }).lean();
  },

  // La reserva para esta petición. Si otra la reserva a la vez, choca con el índice único (11000)
  async reserve({ userId, key, method, path, requestHash }, now = new Date()) {
    const record = await IdempotencyKey.create({
      userId,
      key,
      method,
      path,
      requestHash,
      lockedUntil: lockFrom(now),
      expiresAt: new Date(now.getTime() + IDEMPOTENCY_TTL_MS),
    });
    return record.toObject();
  },

  // Retoma una clave cuya petición murió a medias: solo si sigue en processing y ya ha caducado
  // su bloqueo (si dos lo intentan a la vez, solo una lo consigue)
  takeOver(id, now = new Date()) {
    return IdempotencyKey.findOneAndUpdate(
      { _id: id, state: "processing", lockedUntil: { $lte: now } },
      { $set: { lockedUntil: lockFrom(now) } },
      { returnDocument: "after" }
    ).lean();
  },

  // La respuesta de la petición que ha ido bien. Va con la session de la transacción del cambio
  complete(id, { status, body }, { session } = {}) {
    return IdempotencyKey.updateOne(
      { _id: id },
      { $set: { state: "completed", responseStatus: status, responseBody: body }, $unset: { lockedUntil: 1 } },
      { session }
    );
  },

  // Suelta la clave de una petición que ha fallado: así se puede reintentar con la misma
  release(id) {
    return IdempotencyKey.deleteOne({ _id: id, state: "processing" });
  },
};
