import { holderService } from "../services/holder.service.js";

// El titular "Soy yo" para el servicio de pagos (API interna). Responde { data } como el resto de /internal
export const holderController = {
  async get(req, res) {
    res.json({ data: await holderService.get(req.params.userId, req.query) });
  },
};
