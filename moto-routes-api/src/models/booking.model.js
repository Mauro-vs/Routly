import mongoose from "mongoose";
import { SKU_PATTERN } from "../utils/sku.js";
import { CART_LIMITS } from "./cart.model.js";
import { DEPARTURE_LIMITS } from "./departure.model.js";
import { integer, twoDecimals } from "./validators.js";

//   pending_payment  creada con su pedido: las plazas están apartadas (seatsHeld)
//   confirmed        pagada: las plazas son suyas (seatsBooked)
//   completed        la salida ya terminó
//   expired          el pedido caducó sin pagar
//   cancelled        cancelada
export const BOOKING_STATES = Object.freeze(["pending_payment", "confirmed", "completed", "expired", "cancelled"]);

// Las que ocupan plaza en la salida: una sin pagar la aparta y una pagada la tiene
export const ACTIVE_BOOKING_STATES = Object.freeze(["pending_payment", "confirmed"]);

/**
 * Una reserva: las plazas de un usuario en una salida. Nace con su pedido, una por línea, y se
 * confirma cuando se paga. Sigue la sección 14 de DATABASE.md, con el estado pending_payment antes
 * de confirmed que pide el pago.
 *
 * Sin slug, sin status y sin papelera: no tiene página pública ni se desactiva, cambia de state y
 * se queda para el historial.
 */
const bookingSchema = new mongoose.Schema(
  {
    // RTL-BKG-AAMMDD-XXXXX: el código que ve el rider
    code: { type: String, required: true, unique: true, immutable: true, match: SKU_PATTERN },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    orderId: { type: mongoose.Schema.Types.ObjectId, ref: "Order", required: true, immutable: true },
    paymentId: { type: mongoose.Schema.Types.ObjectId, ref: "Payment", required: true, immutable: true },
    departureId: { type: mongoose.Schema.Types.ObjectId, ref: "Departure", required: true, immutable: true },
    // Copiado de la salida: para que el anfitrión liste sus reservas sin pasar por las salidas
    experienceId: { type: mongoose.Schema.Types.ObjectId, ref: "Experience", required: true, immutable: true },
    seats: { type: Number, required: true, min: 1, max: CART_LIMITS.quantityMax, validate: integer, immutable: true },
    // El precio que se pagó, aunque la salida cambie después
    unitPrice: { type: Number, required: true, min: 0, max: DEPARTURE_LIMITS.priceMax, validate: twoDecimals, immutable: true },
    totalPrice: { type: Number, required: true, min: 0, validate: twoDecimals, immutable: true },
    notes: { type: String, trim: true, maxlength: 500 },
    state: { type: String, enum: BOOKING_STATES, default: "pending_payment" },
    confirmedAt: { type: Date, default: null },
    cancelledAt: { type: Date, default: null },
  },
  { timestamps: true }
);

bookingSchema.virtual("departure", { ref: "Departure", localField: "departureId", foreignField: "_id", justOne: true });
bookingSchema.virtual("user", { ref: "User", localField: "userId", foreignField: "_id", justOne: true });
bookingSchema.virtual("experience", { ref: "Experience", localField: "experienceId", foreignField: "_id", justOne: true });

// Una reserva activa (sin pagar o pagada) por usuario y salida: para más plazas, otra vez el
// carrito cuando esta termine. Una caducada o cancelada no cuenta
bookingSchema.index(
  { userId: 1, departureId: 1 },
  { unique: true, partialFilterExpression: { state: { $in: [...ACTIVE_BOOKING_STATES] } } }
);
// Mis reservas
bookingSchema.index({ userId: 1, createdAt: -1 });
// Las de una salida (y la cuenta de seatsBooked y seatsHeld) y las de un anfitrión
bookingSchema.index({ departureId: 1, state: 1 });
bookingSchema.index({ experienceId: 1, state: 1 });
// Las de un pedido: se confirman o caducan juntas
bookingSchema.index({ orderId: 1 });

export const Booking = mongoose.model("Booking", bookingSchema);
