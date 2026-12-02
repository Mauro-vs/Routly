import mongoose from "mongoose";

/**
 * Ejecuta fn(session) en una transacción de MongoDB y devuelve lo que devuelva fn.
 *
 * Todo lo que se escribe con esa session se guarda junto al final (commit) o no se guarda nada
 * (rollback, si fn lanza un error). Si MongoDB devuelve un error transitorio, por ejemplo un
 * WriteConflict porque otra transacción tiene bloqueado el mismo carrito, el driver repite fn
 * entera hasta que entra (como mucho 120 s). Cualquier otro error sigue su camino hasta el
 * errorHandler, como siempre.
 *
 * Las transacciones solo existen en un replica set: lo comprueba config/db.js al arrancar.
 */
export function withTransaction(fn) {
  return mongoose.connection.transaction(fn);
}
