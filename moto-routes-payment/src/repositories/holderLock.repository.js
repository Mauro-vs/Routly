import { HolderLock } from "../models/holderLock.model.js";
import { ACTIVE_TICKET_STATES, Ticket } from "../models/ticket.model.js";

// La clave de un documento en una salida (models/holderLock.model.js)
const keyOf = (departureId, documentHash) => `${departureId}:${documentHash}`;

export const holderLockRepository = {
  /**
   * Aparta el documento para esa entrada en esa salida, dentro de la transacción. false si ya lo usa
   * otra entrada que sigue ocupando plaza con ese mismo titular (DUPLICATE_HOLDER).
   */
  async claim({ departureId, documentHash, ticketId }, { session }) {
    const _id = keyOf(departureId, documentHash);
    const existing = await HolderLock.findById(_id, null, { session }).lean();
    if (existing && String(existing.ticketId) !== String(ticketId)) {
      const other = await Ticket.findById(existing.ticketId, "state holder.documentHash", { session }).select("+holder.documentHash").lean();
      // Sigue siendo suyo si esa entrada ocupa plaza y no ha cambiado de titular
      if (other && ACTIVE_TICKET_STATES.includes(other.state) && other.holder?.documentHash === documentHash) return false;
    }
    // Escribir siempre (también si ya era suya): así dos transacciones con la misma clave chocan
    await HolderLock.updateOne({ _id }, { $set: { departureId, ticketId } }, { upsert: true, session });
    return true;
  },

  // El borrado RGPD de unas salidas ya pasadas
  deleteByDepartures(departureIds) {
    return HolderLock.deleteMany({ departureId: { $in: departureIds } });
  },
};
