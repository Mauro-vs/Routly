import { reservationService } from "../services/reservation.service.js";

// La API interna de plazas, para el servicio de pagos. Responde { data } como el resto de la API.
// Sin try/catch: Express 5 manda los errores de un async al errorHandler.
export const reservationController = {
  // 201 la primera vez; 200 con la misma reserva si pagos repite el mismo orderId
  async create(req, res) {
    const { created, reservation } = await reservationService.reserve(req.body);
    res.status(created ? 201 : 200).json({ data: reservation });
  },

  async confirm(req, res) {
    res.json({ data: await reservationService.confirm(req.params.orderId, req.body) });
  },

  async release(req, res) {
    res.json({ data: await reservationService.release(req.params.orderId, req.body) });
  },
};
