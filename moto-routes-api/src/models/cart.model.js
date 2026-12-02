import mongoose from "mongoose";
import { integer, twoDecimals } from "./validators.js";

// Límites del carrito: los usan el service y el esquema de Zod (schemas/cart.schema.js).
// quantityMax: plazas de una misma salida; itemsMax: salidas distintas en un carrito
export const CART_LIMITS = Object.freeze({ quantityMax: 10, itemsMax: 20 });

// active: el carrito en uso (uno por usuario). ordered: preparado para cuando el carrito se
// convierta en reservas; en esta fase nadie lo usa
export const CART_STATUSES = Object.freeze(["active", "ordered"]);

export const CART_CURRENCY = "EUR";

/**
 * El carrito de un usuario. Solo guarda de quién es y sus totales: las salidas que lleva están en
 * cart_items (models/cartItem.model.js), una línea por salida. Los totales los calcula siempre la
 * API (cartService.recalculate), nunca llegan en el body.
 *
 * Sin softDeletePlugin ni statusPlugin: un carrito no se audita ni se restaura, se vacía.
 */
const cartSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    status: { type: String, enum: CART_STATUSES, default: "active" },
    // Plazas que cuentan (las de las líneas que se pueden comprar) y su precio total en euros
    totalItems: { type: Number, default: 0, min: 0, validate: integer },
    total: { type: Number, default: 0, min: 0, validate: twoDecimals },
    currency: { type: String, enum: [CART_CURRENCY], default: CART_CURRENCY },
    // Solo para el bloqueo pesimista (cartRepository.lock): cada transacción del carrito empieza
    // sumándole 1, y esa escritura deja el carrito bloqueado para las demás hasta el commit
    lockVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Un único carrito activo por usuario. Si dos peticiones lo crean a la vez, la segunda choca con
// este índice y el service repite su transacción, que ya encuentra el carrito creado
cartSchema.index({ userId: 1 }, { unique: true, partialFilterExpression: { status: "active" } });

export const Cart = mongoose.model("Cart", cartSchema);
