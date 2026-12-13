import mongoose from "mongoose";
import { CART_LIMITS } from "./cart.model.js";
import { integer } from "./validators.js";

/*
 * Las plazas que tiene apartadas o pagadas un pedido del servicio de pagos (moto-routes-payment).
 * Los pedidos son suyos; las plazas, de la API. Esta colección es la que une las dos cosas: una
 * reserva por pedido (orderId, que genera pagos), y esa es la clave que hace idempotente toda la
 * saga del checkout (docs/adr/0001-servicio-de-pagos.md).
 *
 *   held ──confirm──▶ confirmed ──release con lines──▶ partially_released ──...──▶ released
 *     │                   └──────release sin lines (reembolso entero)─────────────▶ released
 *     └──release (caducó, cancelado, compensación) o la red de seguridad──▶ released
 *
 * Solo la tocan services/reservation.service.js (las llamadas de /internal y la red de seguridad)
 * y, de las salidas, solo hold/book/release/bookLate/unbook de departure.repository.js.
 */

export const RESERVATION_STATES = Object.freeze(["held", "confirmed", "released", "partially_released"]);
// Las que ocupan plaza en alguna salida: apartada (held) o pagada (las otras dos)
export const ACTIVE_RESERVATION_STATES = Object.freeze(["held", "confirmed", "partially_released"]);
export const RELEASE_REASONS = Object.freeze(["expired", "cancelled", "compensation", "refund"]);

// La foto de una línea: lo que pagos necesita para su pedido, sus entradas y el check-in sin volver
// a preguntar a la API. Nada cambia una vez creada, salvo releasedSeats (reembolsos parciales)
const lineSchema = new mongoose.Schema(
  {
    departureId: { type: mongoose.Schema.Types.ObjectId, ref: "Departure", required: true },
    experienceId: { type: mongoose.Schema.Types.ObjectId, ref: "Experience", required: true },
    // El usuario del anfitrión: el guía que hará el check-in
    hostUserId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true },
    seats: { type: Number, required: true, min: 1, max: CART_LIMITS.quantityMax, validate: integer },
    unitPriceCents: { type: Number, required: true, min: 0, validate: integer },
    subtotalCents: { type: Number, required: true, min: 0, validate: integer },
    experienceTitle: { type: String, required: true },
    experienceSlug: { type: String, required: true },
    coverImage: { type: new mongoose.Schema({ url: String, alt: String }, { _id: false }), default: null },
    // Dónde se queda (de la experiencia): va en la entrada. null si no lo tiene puesto
    meetingPoint: { type: String, default: null },
    departureSku: { type: String, required: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    // Si los titulares tienen que dar su documento (de la experiencia; por defecto, sí)
    requiresDocument: { type: Boolean, default: true },
    // Las plazas de esta línea que ya han vuelto a la salida (reembolsos de entradas sueltas)
    releasedSeats: { type: Number, default: 0, min: 0, validate: integer },
  },
  { _id: false }
);

// Cada release parcial que ya se ha aplicado, con su id (el del reembolso): repetirlo no hace nada
const releaseSchema = new mongoose.Schema(
  {
    releaseId: { type: String, required: true },
    reason: { type: String, enum: RELEASE_REASONS, required: true },
    lines: [{ _id: false, departureId: { type: mongoose.Schema.Types.ObjectId, required: true }, seats: { type: Number, required: true } }],
    at: { type: Date, required: true },
  },
  { _id: false }
);

const seatReservationSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, immutable: true },
    state: { type: String, enum: RESERVATION_STATES, default: "held" },
    lines: { type: [lineSchema], required: true, validate: (lines) => lines.length > 0 },
    totalCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    totalItems: { type: Number, required: true, min: 1, validate: integer, immutable: true },
    // El de pagos. La red de seguridad suelta las held a expiresAt + RESERVATION_GRACE_MINUTES
    expiresAt: { type: Date, required: true },
    confirmedAt: { type: Date, default: null },
    releasedAt: { type: Date, default: null },
    releaseReason: { type: String, enum: [...RELEASE_REASONS, null], default: null },
    releases: { type: [releaseSchema], default: [] },
    // Solo para que reservationRepository.lock tenga algo que escribir (como el carrito)
    lockVersion: { type: Number, default: 0 },
  },
  { timestamps: true, collection: "seat_reservations" }
);

// Una por pedido: la clave de idempotencia de toda la saga
seatReservationSchema.index({ orderId: 1 }, { unique: true });
// La red de seguridad: las held caducadas
seatReservationSchema.index({ state: 1, expiresAt: 1 });
// Las de una salida (DEPARTURE_HAS_BOOKINGS y check:integrity)
seatReservationSchema.index({ "lines.departureId": 1, state: 1 });
// Las de un usuario (BOOKING_ALREADY_EXISTS)
seatReservationSchema.index({ userId: 1, state: 1 });

export const SeatReservation = mongoose.model("SeatReservation", seatReservationSchema);
