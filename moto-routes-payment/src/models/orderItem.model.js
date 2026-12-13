import mongoose from "mongoose";

const integer = { validator: Number.isInteger, message: "{PATH} must be an integer" };

/*
 * Una línea de un pedido: una salida y sus plazas, con la foto que devolvió la API al apartarlas
 * (precio, título, fechas...). No cambia nunca: si luego cambia la salida, el pedido enseña lo que
 * se compró. Colección order_items (con las líneas de los pedidos viejos de la API, migradas).
 */
const orderItemSchema = new mongoose.Schema(
  {
    orderId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    departureId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    experienceId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    // El usuario del anfitrión: el guía que hará el check-in
    hostUserId: { type: mongoose.Schema.Types.ObjectId, required: true, immutable: true },
    seats: { type: Number, required: true, min: 1, validate: integer, immutable: true },
    unitPriceCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    subtotalCents: { type: Number, required: true, min: 0, validate: integer, immutable: true },
    experienceTitle: { type: String, required: true, immutable: true },
    experienceSlug: { type: String, required: true, immutable: true },
    coverImage: { type: new mongoose.Schema({ url: String, alt: String }, { _id: false }), default: null },
    // Dónde se queda: lo enseña la entrada. null en los pedidos de antes de tenerlo
    meetingPoint: { type: String, default: null, immutable: true },
    departureSku: { type: String, required: true, immutable: true },
    startAt: { type: Date, required: true, immutable: true },
    endAt: { type: Date, required: true, immutable: true },
    requiresDocument: { type: Boolean, default: true, immutable: true },
  },
  { timestamps: true, collection: "order_items" }
);

// Igual que el de la API
orderItemSchema.index({ orderId: 1 });
orderItemSchema.index({ departureId: 1 });
// Las salidas de un guía (fase 6)
orderItemSchema.index({ hostUserId: 1, startAt: 1 });

export const OrderItem = mongoose.model("OrderItem", orderItemSchema);
