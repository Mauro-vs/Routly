import mongoose from "mongoose";
import { CODE_PATTERN } from "../utils/codes.js";

/*
 * Un pedido: lo que había en el carrito al pulsar "Finalizar reserva". Sus líneas están en
 * order_items, su pago en payments y sus entradas en tickets (una por plaza). Las plazas son de la
 * API: aquí solo se sabe en qué punto están (stockState), y se cambian con POST /internal/...
 *
 *   order.state   pending ──paid──▶ paid ──(todo reembolsado)──▶ refunded
 *                    ├── ORDER_HOLD_MINUTES sin pagar ──▶ expired
 *                    └── el comprador lo cancela ──▶ cancelled
 *   stockState    held ──▶ confirmed | released | release_pending (hay que soltar y la API no respondió:
 *                 el barrido lo reintenta)
 *
 * CONVIVENCIA hasta la fase 4: la colección orders la comparten este servicio y los pedidos viejos
 * de la API. Los de aquí llevan SIEMPRE stockState (required) y los de la API nunca: cada uno filtra
 * por eso (OWN_ORDERS aquí, API_ORDERS en la API). En la fase 4 la API deja de tener pedidos.
 */
export const ORDER_STATES = Object.freeze(["pending", "paid", "expired", "cancelled", "refunded"]);
export const STOCK_STATES = Object.freeze(["held", "confirmed", "released", "release_pending"]);
export const ORDER_CURRENCY = "EUR";
// Por qué se sueltan las plazas (el reason de /internal/reservations/:orderId/release)
export const STOCK_RELEASE_REASONS = Object.freeze(["expired", "cancelled", "compensation", "refund"]);

// El filtro de todas las consultas de pedidos de este servicio (ver CONVIVENCIA arriba)
export const OWN_ORDERS = Object.freeze({ stockState: { $exists: true } });

const integer = { validator: Number.isInteger, message: "{PATH} must be an integer" };

const orderSchema = new mongoose.Schema(
  {
    // RTL-ORD-AAMMDD-XXXXX. unique en el campo, como en la API: el mismo índice code_1
    code: { type: String, required: true, unique: true, immutable: true, match: CODE_PATTERN },
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // Foto del comprador al comprar (users es de la API)
    buyer: {
      type: new mongoose.Schema({ name: { type: String, required: true }, email: { type: String, required: true } }, { _id: false }),
      required: true,
    },
    state: { type: String, enum: ORDER_STATES, default: "pending" },
    stockState: { type: String, enum: STOCK_STATES, required: true },
    // Por qué hay que soltar (o se soltaron) las plazas: lo que reintenta el barrido si quedó release_pending
    stockReleaseReason: { type: String, enum: [...STOCK_RELEASE_REASONS, null], default: null },
    totalCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    totalItems: { type: Number, required: true, min: 1, validate: integer, immutable: true },
    currency: { type: String, enum: [ORDER_CURRENCY], default: ORDER_CURRENCY, immutable: true },
    // Hasta cuándo están apartadas las plazas (el de la reserva de la API)
    expiresAt: { type: Date, required: true },
    paidAt: { type: Date, default: null },
    expiredAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
    refundedCents: { type: Number, default: 0, min: 0, validate: integer },
    // Solo para que lock tenga algo que escribir: dos cambios a la vez van uno detrás de otro
    lockVersion: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "orders" }
);

// Los tres primeros, iguales que los de la API (mismo nombre y opciones: no chocan)
orderSchema.index({ userId: 1, createdAt: -1 });
orderSchema.index({ state: 1, expiresAt: 1 });
// Los que el barrido tiene que volver a soltar
orderSchema.index({ stockState: 1 });
// Las ventas (fase 9)
orderSchema.index({ state: 1, paidAt: -1 });

export const Order = mongoose.model("Order", orderSchema);
