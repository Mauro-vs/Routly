import mongoose from "mongoose";

/*
 * Quién ha visto datos de los titulares de otros (RGPD): la lista de asistentes, un check-in o la
 * entrada de otro (el admin). Solo se registra quién, qué y cuándo, nunca los datos vistos. Se borra
 * solo al año (TTL).
 */
export const ACCESS_ACTIONS = Object.freeze(["attendees", "check_in", "check_in_undo", "ticket"]);
const ONE_YEAR_SECONDS = 365 * 24 * 60 * 60;

const accessLogSchema = new mongoose.Schema(
  {
    actorId: { type: mongoose.Schema.Types.ObjectId, required: true },
    actorRole: { type: String, required: true },
    action: { type: String, enum: ACCESS_ACTIONS, required: true },
    departureId: { type: mongoose.Schema.Types.ObjectId, default: null },
    ticketId: { type: mongoose.Schema.Types.ObjectId, default: null },
    // El X-Request-Id: el mismo que en la gateway
    requestId: { type: String, default: null },
    at: { type: Date, required: true, default: () => new Date() },
  },
  { collection: "access_logs", versionKey: false }
);

accessLogSchema.index({ at: 1 }, { expireAfterSeconds: ONE_YEAR_SECONDS });
accessLogSchema.index({ departureId: 1, at: -1 });

export const AccessLog = mongoose.model("AccessLog", accessLogSchema);
