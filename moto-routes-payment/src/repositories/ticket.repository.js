import { Ticket } from "../models/ticket.model.js";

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
};
