import { Cart } from "../models/cart.model.js";

// Solo consultas: las reglas del carrito están en services/cart.service.js. Cada función acepta
// { session } para ir dentro de la transacción del service (utils/transaction.js); sin ella
// funciona igual, fuera de una transacción
export const cartRepository = {
  // El carrito en uso de un usuario, o null
  findActiveByUser(userId, { session } = {}) {
    return Cart.findOne({ userId, status: "active" }, null, { session }).lean();
  },

  /**
   * El bloqueo pesimista: la primera operación de cada transacción del carrito.
   *
   *   SQL                                              MongoDB
   *   BEGIN                                            withTransaction (utils/transaction.js)
   *   SELECT … FROM carts WHERE user_id = ? FOR UPDATE  este findOneAndUpdate con $inc
   *   la otra transacción espera                       la otra recibe WriteConflict y se repite
   *   COMMIT                                           commit: se suelta el bloqueo
   *
   * MongoDB no tiene SELECT … FOR UPDATE, pero una transacción que escribe en un documento lo deja
   * bloqueado para las demás hasta su commit. lockVersion solo está para que haya una escritura.
   * Con create: true (al añadir) crea el carrito si no existe; si no, devuelve null.
   */
  lock(userId, { session, create = false }) {
    return Cart.findOneAndUpdate(
      { userId, status: "active" },
      { $inc: { lockVersion: 1 } },
      { session, upsert: create, returnDocument: "after", setDefaultsOnInsert: true }
    ).lean();
  },

  // Los totales que calcula cartService.recalculate. Devuelve el carrito ya actualizado
  saveTotals(id, { totalItems, total }, { session } = {}) {
    return Cart.findOneAndUpdate(
      { _id: id },
      { totalItems, total },
      { session, returnDocument: "after", runValidators: true }
    ).lean();
  },
};
