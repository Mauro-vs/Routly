import { CartItem } from "../models/cartItem.model.js";

// Lo que hace falta de la salida para saber si se puede comprar y para pintar la línea. Una salida
// eliminada no llega (el soft delete la filtra en el populate): la línea sale como no disponible
const DEPARTURE_FIELDS = "slug sku startAt endAt price capacity seatsBooked state isActive";

// De la experiencia, su título y su slug; de su anfitrión, el nombre
const withRelations = (query) =>
  query
    .populate("departure", DEPARTURE_FIELDS)
    .populate({ path: "experience", select: "title slug hostId", populate: { path: "host", select: "name slug" } });

// Solo consultas: las reglas del carrito están en services/cart.service.js
export const cartItemRepository = {
  // Las líneas de un carrito, en el orden en que se añadieron, con su salida y su experiencia
  findByCart(cartId) {
    return withRelations(CartItem.find({ cartId }).sort({ createdAt: 1, _id: 1 })).lean();
  },

  // Una línea, solo si es de ese carrito (la de otro usuario no se encuentra)
  findInCart(cartId, itemId) {
    return CartItem.findOne({ _id: itemId, cartId }).lean();
  },

  findByDeparture(cartId, departureId) {
    return CartItem.findOne({ cartId, departureId }).lean();
  },

  countByCart(cartId) {
    return CartItem.countDocuments({ cartId });
  },

  async create(data) {
    return (await CartItem.create(data)).toObject();
  },

  // Plazas y precio de una línea (al añadir otra vez la salida o al cambiar la cantidad)
  updateById(id, data) {
    return CartItem.findOneAndUpdate({ _id: id }, data, { returnDocument: "after", runValidators: true }).lean();
  },

  // Los precios nuevos que ha encontrado el recálculo, en una sola operación
  updatePrices(changes) {
    if (changes.length === 0) return null;
    return CartItem.bulkWrite(
      changes.map(({ _id, price }) => ({ updateOne: { filter: { _id }, update: { $set: { price } } } }))
    );
  },

  deleteById(id) {
    return CartItem.deleteOne({ _id: id });
  },

  deleteByCart(cartId) {
    return CartItem.deleteMany({ cartId });
  },
};
