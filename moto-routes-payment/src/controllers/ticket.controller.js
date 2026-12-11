// Las entradas, lo del guía y el check-in. Fábrica, como los demás: sin try/catch (Express 5 manda los
// errores de un async al errorHandler)
export function createTicketController({ ticketService }) {
  return {
    async mine(req, res) {
      const { when, page, limit } = req.query;
      const { data, total } = await ticketService.mine(req.user, { when, page, limit });
      res.set({ "X-Total-Count": String(total), "X-Page": String(page), "X-Limit": String(limit) });
      res.json({ data });
    },

    async find(req, res) {
      res.json({ data: await ticketService.get(req.user, req.params.id, { requestId: req.id }) });
    },

    async changeHolder(req, res) {
      res.json({ data: await ticketService.changeHolder(req.user, req.params.id, req.body, { requestId: req.id }) });
    },

    async departures(req, res) {
      res.json({ data: await ticketService.departures(req.user) });
    },

    async attendees(req, res) {
      res.json({ data: await ticketService.attendees(req.user, req.params.departureId, { requestId: req.id }) });
    },

    async checkIn(req, res) {
      res.json({ data: await ticketService.checkIn(req.user, req.body, { requestId: req.id }) });
    },

    async undoCheckIn(req, res) {
      res.json({ data: await ticketService.undoCheckIn(req.user, req.params.ticketId, { requestId: req.id }) });
    },
  };
}
