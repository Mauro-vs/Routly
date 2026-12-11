import mongoose from "mongoose";
import { Ticket } from "../models/ticket.model.js";

// Las que salen en "Mis entradas": pagadas (también las ya usadas, perdidas o devueltas). Las de un
// pedido sin pagar están en "Mis compras"
export const MY_TICKET_STATES = Object.freeze(["valid", "checked_in", "no_show", "refunded"]);
// Las que cuentan como vendidas en una salida
export const SOLD_TICKET_STATES = Object.freeze(["valid", "checked_in", "no_show"]);
const oid = (id) => new mongoose.Types.ObjectId(String(id));

export const ticketRepository = {
  createMany(tickets, { session }) {
    return Ticket.insertMany(tickets, { session });
  },

  findByOrder(orderId, { session } = {}) {
    return Ticket.find({ orderId }, null, { session }).sort({ startAt: 1, code: 1 }).lean();
  },

  findByIdsForOrder(orderId, ids, { session } = {}) {
    return Ticket.find({ orderId, _id: { $in: ids } }, null, { session }).lean();
  },

  // Pagado: las entradas que esperaban el pago (o caducaron, si pagó tarde) pasan a valid
  validate(orderId, { session }) {
    return Ticket.updateMany({ orderId, state: { $in: ["pending_payment", "expired", "cancelled"] } }, { state: "valid" }, { session });
  },

  // Reembolsadas: solo las que siguen valid (dos reembolsos a la vez no cuentan una dos veces)
  refund(orderId, ids, { session }) {
    return Ticket.updateMany({ orderId, _id: { $in: ids }, state: "valid" }, { state: "refunded" }, { session });
  },

  // Las entradas sin pagar de un pedido pasan a expired o cancelled
  closeUnpaid(orderId, state, { session }) {
    return Ticket.updateMany({ orderId, state: "pending_payment" }, { state }, { session });
  },

  findById(id, { session, withDocumentHash = false } = {}) {
    const query = Ticket.findById(id, null, { session });
    if (withDocumentHash) query.select("+holder.documentHash");
    return query.lean();
  },

  findByCode(code) {
    return Ticket.findOne({ code }).lean();
  },

  // Mis entradas: las que compré y las que están a mi nombre (mi correo). upcoming: la salida no ha
  // terminado, de la más próxima a la más lejana; past: ya terminó, de la última a la primera
  findMine({ userId, email }, { when, now, skip, limit }) {
    const filter = {
      $or: [{ userId }, { "holder.email": email }],
      state: { $in: MY_TICKET_STATES },
      endAt: when === "past" ? { $lt: now } : { $gte: now },
    };
    return Promise.all([
      Ticket.find(filter)
        .sort(when === "past" ? { startAt: -1, code: 1 } : { startAt: 1, code: 1 })
        .skip(skip)
        .limit(limit)
        .lean(),
      Ticket.countDocuments(filter),
    ]);
  },

  // Las entradas vendidas de una salida (la lista de asistentes), por titular
  findSoldByDeparture(departureId) {
    return Ticket.find({ departureId, state: { $in: SOLD_TICKET_STATES } }).sort({ "holder.fullName": 1, code: 1 }).lean();
  },

  // ¿De quién es la salida? Una entrada cualquiera lo sabe (hostUserId es la foto de la compra)
  findOneByDeparture(departureId) {
    return Ticket.findOne({ departureId }, "hostUserId departureId experienceId startAt endAt").lean();
  },

  // Contadores de una salida para el guía
  async countsByDeparture(departureId) {
    const rows = await Ticket.aggregate([
      { $match: { departureId: oid(departureId), state: { $in: SOLD_TICKET_STATES } } },
      { $group: { _id: "$state", count: { $sum: 1 } } },
    ]);
    const by = Object.fromEntries(rows.map((row) => [row._id, row.count]));
    const checkedIn = by.checked_in ?? 0;
    const valid = by.valid ?? 0;
    const noShow = by.no_show ?? 0;
    return { sold: checkedIn + valid + noShow, checkedIn, pending: valid, noShow };
  },

  // Las salidas de un anfitrión (o todas, para el admin) que no han terminado, con sus cifras
  departuresSummary({ hostUserId, now }) {
    return Ticket.aggregate([
      { $match: { ...(hostUserId && { hostUserId: oid(hostUserId) }), endAt: { $gte: now }, state: { $in: [...SOLD_TICKET_STATES, "pending_payment"] } } },
      {
        $group: {
          _id: "$departureId",
          experienceId: { $first: "$experienceId" },
          hostUserId: { $first: "$hostUserId" },
          startAt: { $first: "$startAt" },
          endAt: { $first: "$endAt" },
          sold: { $sum: { $cond: [{ $in: ["$state", SOLD_TICKET_STATES] }, 1, 0] } },
          checkedIn: { $sum: { $cond: [{ $eq: ["$state", "checked_in"] }, 1, 0] } },
          pendingPayment: { $sum: { $cond: [{ $eq: ["$state", "pending_payment"] }, 1, 0] } },
        },
      },
      { $sort: { startAt: 1, _id: 1 } },
    ]);
  },

  /**
   * Cambia el titular si la entrada sigue como estaba (misma versión y un estado que lo permite) y
   * sube qrVersion: los QR anteriores dejan de valer. null si otra petición la cambió antes.
   */
  changeHolder(id, { fromVersion, states, holder }, { session }) {
    return Ticket.findOneAndUpdate(
      { _id: id, qrVersion: fromVersion, state: { $in: states } },
      { $set: { holder }, $inc: { qrVersion: 1 } },
      { session, returnDocument: "after" }
    ).lean();
  },

  /**
   * El check-in, con una escritura condicional: solo si sigue valid (y con esa versión del QR, si se
   * escaneó). Dos guías a la vez: uno la modifica y el otro recibe null.
   */
  checkIn(id, { qrVersion, by, method, at }) {
    return Ticket.findOneAndUpdate(
      { _id: id, state: "valid", ...(qrVersion !== undefined && { qrVersion }) },
      { $set: { state: "checked_in", checkedInAt: at, checkedInBy: by, checkInMethod: method } },
      { returnDocument: "after" }
    ).lean();
  },

  // Deshacer un check-in reciente (since: desde cuándo se puede)
  undoCheckIn(id, { since }) {
    return Ticket.findOneAndUpdate(
      { _id: id, state: "checked_in", checkedInAt: { $gte: since } },
      { $set: { state: "valid", checkedInAt: null, checkedInBy: null, checkInMethod: null } },
      { returnDocument: "after" }
    ).lean();
  },

  // Barrido: las valid de salidas ya terminadas no vinieron
  markNoShows(now) {
    return Ticket.updateMany({ state: "valid", endAt: { $lt: now } }, { $set: { state: "no_show", noShowAt: now } });
  },

  // Barrido RGPD: el documento de los titulares de salidas que terminaron antes de before
  async eraseDocuments(before, now) {
    const withDocument = {
      endAt: { $lt: before },
      "holder.documentErasedAt": null,
      $or: [{ "holder.documentLast4": { $ne: null } }, { "holder.documentHash": { $ne: null } }],
    };
    const departureIds = await Ticket.distinct("departureId", withDocument);
    const { modifiedCount } = await Ticket.updateMany(withDocument, {
      $set: { "holder.documentLast4": null, "holder.documentHash": null, "holder.documentErasedAt": now },
    });
    return { erased: modifiedCount, departureIds };
  },
};
