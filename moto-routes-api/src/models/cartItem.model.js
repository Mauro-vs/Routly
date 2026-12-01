import mongoose from "mongoose";
import { CART_LIMITS } from "./cart.model.js";
import { DEPARTURE_LIMITS } from "./departure.model.js";
import { integer, twoDecimals } from "./validators.js";

// El estado de una línea al leer el carrito (no se guarda: lo calcula cartService.recalculate)
//   ok               se puede comprar tal cual
//   price_changed    la salida ha cambiado de precio desde que se añadió (se avisa una vez)
//   not_enough_seats pide más plazas de las que quedan libres
//   unavailable      la salida ya no se puede reservar (cancelada, pasada, oculta o eliminada)
export const CART_ITEM_STATUSES = Object.freeze(["ok", "price_changed", "not_enough_seats", "unavailable"]);

/**
 * Una línea del carrito: una salida (la variante de una experiencia) con sus plazas. Va ligada a
 * su carrito por cartId. El precio por persona se copia de la salida al añadirla y se actualiza
 * al recalcular el carrito.
 */
const cartItemSchema = new mongoose.Schema(
  {
    cartId: { type: mongoose.Schema.Types.ObjectId, ref: "Cart", required: true, index: true },
    // El id_variant: la salida elegida
    departureId: { type: mongoose.Schema.Types.ObjectId, ref: "Departure", required: true },
    // Copiado de la salida al añadir: para pintar la línea con su experiencia sin otra consulta
    experienceId: { type: mongoose.Schema.Types.ObjectId, ref: "Experience", required: true },
    // Plazas
    quantity: { type: Number, required: true, min: 1, max: CART_LIMITS.quantityMax, validate: integer },
    // Euros por persona
    price: { type: Number, required: true, min: 0, max: DEPARTURE_LIMITS.priceMax, validate: twoDecimals },
  },
  { timestamps: true, collection: "cart_items" }
);

cartItemSchema.virtual("departure", {
  ref: "Departure",
  localField: "departureId",
  foreignField: "_id",
  justOne: true,
});
cartItemSchema.virtual("experience", {
  ref: "Experience",
  localField: "experienceId",
  foreignField: "_id",
  justOne: true,
});

// Una salida aparece una sola vez en un carrito: añadirla otra vez suma plazas
cartItemSchema.index({ cartId: 1, departureId: 1 }, { unique: true });

export const CartItem = mongoose.model("CartItem", cartItemSchema);
