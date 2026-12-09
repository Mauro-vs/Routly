import mongoose from "mongoose";
import { SKU_PATTERN } from "../utils/sku.js";
import { CART_CURRENCY } from "./cart.model.js";
import { integer, twoDecimals } from "./validators.js";

// Cuánto tiempo se apartan las plazas de un pedido sin pagar. Pasado ese tiempo el pedido caduca
// y las plazas vuelven a la salida
export const ORDER_HOLD_MINUTES = 15;

//   pending    creado desde el carrito, con sus plazas apartadas (seatsHeld) hasta expiresAt
//   paid       pagado: sus reservas están confirmadas
//   expired    pasó expiresAt sin pagar: las plazas han vuelto a la salida
//   cancelled  el rider lo canceló antes de pagar
export const ORDER_STATES = Object.freeze(["pending", "paid", "expired", "cancelled"]);

/**
 * Un pedido: lo que había en el carrito al pulsar "Finalizar reserva". Sus líneas están en
 * order_items (models/orderItem.model.js), su pago en payments y sus reservas en bookings, una por
 * línea. Los importes los calcula siempre la API: el de Stripe sale de totalCents.
 *
 * Sin softDeletePlugin ni statusPlugin: un pedido no se borra ni se desactiva, cambia de state y se
 * queda para el historial.
 */
const orderSchema = new mongoose.Schema(
  {
    // RTL-ORD-AAMMDD-XXXXX, como el SKU de las salidas (utils/sku.js)
    code: { type: String, required: true, unique: true, immutable: true, match: SKU_PATTERN },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    state: { type: String, enum: ORDER_STATES, default: "pending" },
    // En euros, con dos decimales, y en céntimos: lo que se cobra en Stripe
    total: { type: Number, required: true, min: 0, validate: twoDecimals, immutable: true },
    totalCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    // Plazas de todas sus líneas
    totalItems: { type: Number, required: true, min: 1, validate: integer, immutable: true },
    currency: { type: String, enum: [CART_CURRENCY], default: CART_CURRENCY, immutable: true },
    // Hasta cuándo están apartadas las plazas
    expiresAt: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    // Solo para el bloqueo pesimista (orderRepository.lock), como el del carrito
    lockVersion: { type: Number, default: 0 },
  },
  { timestamps: true }
);

// Mis pedidos, del más reciente al más antiguo
orderSchema.index({ userId: 1, createdAt: -1 });
// El barrido de los pedidos sin pagar que ya han caducado
orderSchema.index({ state: 1, expiresAt: 1 });

export const Order = mongoose.model("Order", orderSchema);
