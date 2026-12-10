import mongoose from "mongoose";
import { CODE_PATTERN } from "../utils/codes.js";

const integer = { validator: Number.isInteger, message: "{PATH} must be an integer" };

/*
 * Una entrada: una plaza de un pedido, a nombre de su titular. Sustituye a las bookings de la API.
 *
 *   pending_payment ──▶ valid ──▶ checked_in
 *         │              ├──▶ no_show (la salida terminó y no vino)
 *         │              └──▶ cancelled / refunded
 *         └──▶ expired / cancelled
 *
 * En la fase 3 la primera entrada es del comprador y las demás quedan sin titular (holder null): los
 * titulares nominales, el documento y el QR llegan en la fase 6. El QR no lleva datos personales.
 */
export const TICKET_STATES = Object.freeze(["pending_payment", "valid", "checked_in", "no_show", "cancelled", "refunded", "expired"]);
export const DOCUMENT_TYPES = Object.freeze(["dni", "nie", "passport"]);

const holderSchema = new mongoose.Schema(
  {
    fullName: { type: String, required: true, trim: true, maxlength: 120 },
    email: { type: String, required: true, trim: true, lowercase: true, maxlength: 254 },
    documentType: { type: String, enum: [...DOCUMENT_TYPES, null], default: null },
    // Los 4 últimos caracteres y una huella HMAC (fase 6): nunca el número en claro
    documentLast4: { type: String, default: null },
    documentHash: { type: String, default: null, select: false },
    isBuyer: { type: Boolean, default: false },
  },
  { _id: false }
);

const ticketSchema = new mongoose.Schema(
  {
    // RTL-TKT-AAMMDD-XXXXX: lo que se teclea si el QR no se puede leer
    code: { type: String, required: true, unique: true, immutable: true, match: CODE_PATTERN },
    orderId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    orderItemId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // El comprador
    userId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // Foto de la salida para el check-in sin preguntar a la API
    departureId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    experienceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    hostUserId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    startAt: { type: Date, required: true },
    endAt: { type: Date, required: true },
    holder: { type: holderSchema, default: null },
    state: { type: String, enum: TICKET_STATES, default: "pending_payment" },
    priceCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    // Sube al cambiar de titular o reemitir: los QR con una versión anterior dejan de valer
    qrVersion: { type: Number, default: 1, min: 1, validate: integer },
    checkedInAt: { type: Date, default: null },
    checkedInBy: { type: mongoose.Schema.Types.ObjectId, default: null },
    checkInMethod: { type: String, enum: ["qr", "manual", null], default: null },
  },
  { timestamps: true, collection: "tickets" }
);

ticketSchema.index({ orderId: 1 });
ticketSchema.index({ userId: 1, startAt: 1 });
ticketSchema.index({ departureId: 1, state: 1 });
ticketSchema.index({ "holder.email": 1, startAt: 1 });

export const Ticket = mongoose.model("Ticket", ticketSchema);
