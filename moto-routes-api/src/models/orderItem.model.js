import mongoose from "mongoose";
import { CART_LIMITS } from "./cart.model.js";
import { DEPARTURE_LIMITS } from "./departure.model.js";
import { integer, twoDecimals } from "./validators.js";

/**
 * Una línea de un pedido: una salida con sus plazas, copiada de la línea del carrito. Guarda una
 * foto de lo comprado (título, fechas, precio) para pintarla aunque la salida cambie después.
 * Nada cambia una vez creada.
 */
const orderItemSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, immutable: true },
    departureId: { type: mongoose.Schema.Types.ObjectId, ref: "Departure", required: true, immutable: true },
    experienceId: { type: mongoose.Schema.Types.ObjectId, ref: "Experience", required: true, immutable: true },
    seats: { type: Number, required: true, min: 1, max: CART_LIMITS.quantityMax, validate: integer, immutable: true },
    // Euros por persona y euros de la línea (unitPrice × seats)
    unitPrice: { type: Number, required: true, min: 0, max: DEPARTURE_LIMITS.priceMax, validate: twoDecimals, immutable: true },
    subtotal: { type: Number, required: true, min: 0, validate: twoDecimals, immutable: true },
    // La foto
    experienceTitle: { type: String, required: true, immutable: true },
    experienceSlug: { type: String, required: true, immutable: true },
    departureSku: { type: String, required: true, immutable: true },
    startAt: { type: Date, required: true, immutable: true },
    endAt: { type: Date, required: true, immutable: true },
  },
  { timestamps: true, collection: "order_items" }
);

orderItemSchema.index({ orderId: 1 });

export const OrderItem = mongoose.model("OrderItem", orderItemSchema);
