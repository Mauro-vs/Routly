import mongoose from "mongoose";

/**
 * Ejecuta fn(session) en una transacción de MongoDB y devuelve lo que devuelva fn, como en la API:
 * o se guarda todo (el pedido, sus líneas, su pago, sus entradas y la Idempotency-Key) o nada. Con
 * un error transitorio (WriteConflict: otra transacción tiene bloqueado el mismo pedido) el driver
 * repite fn entera. Solo hay transacciones en un replica set (config/db.js lo comprueba al arrancar).
 */
export function withTransaction(fn) {
  return mongoose.connection.transaction(fn);
}
