import { Ticket } from "../models/ticket.model.js";

export const ticketRepository = {
  createMany(tickets, { session }) {
    return Ticket.insertMany(tickets, { session });
  },

  findByOrder(orderId, { session } = {}) {
    return Ticket.find({ orderId }, null, { session }).sort({ startAt: 1, code: 1 }).lean();
  },

  // Las entradas sin pagar de un pedido pasan a expired o cancelled
  closeUnpaid(orderId, state, { session }) {
    return Ticket.updateMany({ orderId, state: "pending_payment" }, { state }, { session });
  },
};
