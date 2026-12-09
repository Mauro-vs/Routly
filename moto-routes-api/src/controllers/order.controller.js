import { orderService } from "../services/order.service.js";

// Los pedidos de la sesión. Cada método lee la petición, llama al service y responde { data }, como
// el carrito. Sin try/catch: Express 5 manda los errores de un async al errorHandler.
export const orderController = {
  async create(req, res) {
    // req.idempotency: la Idempotency-Key reservada (middlewares/idempotency.js), o undefined
    res.status(201).json({ data: await orderService.create(req.user, req.body, { idempotency: req.idempotency }) });
  },

  async mine(req, res) {
    res.json({ data: await orderService.mine(req.user) });
  },

  async find(req, res) {
    res.json({ data: await orderService.find(req.user, req.params.id) });
  },

  async cancel(req, res) {
    res.json({ data: await orderService.cancel(req.user, req.params.id) });
  },

  // El barrido de caducados, ahora (el mismo que lanza server.js cada minuto)
  async expire(req, res) {
    res.json({ data: await orderService.expirePending() });
  },
};
