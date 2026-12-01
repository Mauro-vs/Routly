import { Cart } from "../models/cart.model.js";

// Solo consultas: las reglas del carrito están en services/cart.service.js
export const cartRepository = {
  // El carrito en uso de un usuario, o null
  findActiveByUser(userId) {
    return Cart.findOne({ userId, status: "active" }).lean();
  },

  async create(userId) {
    return (await Cart.create({ userId })).toObject();
  },

  // Los totales que calcula cartService.recalculate. Devuelve el carrito ya actualizado
  saveTotals(id, { totalItems, total }) {
    return Cart.findOneAndUpdate({ _id: id }, { totalItems, total }, { returnDocument: "after", runValidators: true }).lean();
  },
};
