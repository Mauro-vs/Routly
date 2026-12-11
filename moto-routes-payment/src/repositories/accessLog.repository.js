import { AccessLog } from "../models/accessLog.model.js";

export const accessLogRepository = {
  // { actorId, actorRole, action, departureId?, ticketId?, requestId? }
  record(entry) {
    return AccessLog.create({ ...entry, at: new Date() });
  },

  findByDeparture(departureId) {
    return AccessLog.find({ departureId }).sort({ at: -1 }).lean();
  },
};
