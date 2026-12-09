import { CartItem } from "../models/cartItem.model.js";

// Lo que hace falta de la salida para saber si se puede comprar y para pintar la línea. Una salida
// eliminada no llega (el soft delete la filtra en el populate): la línea sale como no disponible
const DEPARTURE_FIELDS = "slug sku startAt endAt price capacity seatsBooked seatsHeld state isActive";

// De la experiencia, su título y su slug; de su anfitrión, el nombre
const withRelations = (query) =>
  query
    .populate("departure", DEPARTURE_FIELDS)
    .populate({ path: "experience", select: "title slug hostId", populate: { path: "host", select: "name slug" } });

// Solo consultas: las reglas del carrito están en services/cart.service.js. Cada función acepta
// { session } para ir dentro de la transacción del service; el populate la hereda
export const cartItemRepository = {
  // Las líneas de un carrito, en el orden en que se añadieron, con su salida y su experiencia
  findByCart(cartId, { session } = {}) {
    return withRelations(CartItem.find({ cartId }, null, { session }).sort({ createdAt: 1, _id: 1 })).lean();
  },

  // Una línea, solo si es de ese carrito (la de otro usuario no se encuentra)
  findInCart(cartId, itemId, { session } = {}) {
    return CartItem.findOne({ _id: itemId, cartId }, null, { session }).lean();
  },

  findByDeparture(cartId, departureId, { session } = {}) {
    return CartItem.findOne({ cartId, departureId }, null, { session }).lean();
  },

  countByCart(cartId, { session } = {}) {
    return CartItem.countDocuments({ cartId }, { session });
  },

  async create(data, { session } = {}) {
    const [item] = await CartItem.create([data], { session });
    return item.toObject();
  },

  // Plazas y precio de una línea (al añadir otra vez la salida o al cambiar la cantidad)
  updateById(id, data, { session } = {}) {
    return CartItem.findOneAndUpdate({ _id: id }, data, { session, returnDocument: "after", runValidators: true }).lean();
  },

  // Los precios nuevos que ha encontrado el recálculo, en una sola operación
  updatePrices(changes, { session } = {}) {
    if (changes.length === 0) return null;
    return CartItem.bulkWrite(
      changes.map(({ _id, price }) => ({ updateOne: { filter: { _id }, update: { $set: { price } } } })),
      { session }
    );
  },

  deleteById(id, { session } = {}) {
    return CartItem.deleteOne({ _id: id }, { session });
  },

  deleteByCart(cartId, { session } = {}) {
    return CartItem.deleteMany({ cartId }, { session });
  },
};
