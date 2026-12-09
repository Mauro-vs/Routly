import { bookingService } from "../services/booking.service.js";
import { sendList } from "../utils/listQuery.js";

// Leer reservas: las mías (la web, { data }) y el listado del panel (array con sus cabeceras de
// paginación, como los demás listados del panel)
export const bookingController = {
  async mine(req, res) {
    res.json({ data: await bookingService.mine(req.user) });
  },

  async list(req, res) {
    sendList(res, await bookingService.search(req.query, req.user));
  },
};
