import { cartService } from "../services/cart.service.js";

// El carrito de la sesión. Cada método lee la petición, llama al service y responde { data } con
// el carrito entero ya recalculado, como la tienda. Sin try/catch: Express 5 manda los errores de
// un async al errorHandler.
export const cartController = {
  async find(req, res) {
    res.json({ data: await cartService.find(req.user) });
  },

  async addItem(req, res) {
    // req.idempotency: la Idempotency-Key reservada (middlewares/idempotency.js), o undefined
    res.status(201).json({ data: await cartService.addItem(req.user, req.body, { idempotency: req.idempotency }) });
  },

  async updateItem(req, res) {
    res.json({ data: await cartService.updateItem(req.user, req.params.itemId, req.body) });
  },

  async removeItem(req, res) {
    res.json({ data: await cartService.removeItem(req.user, req.params.itemId) });
  },

  async clear(req, res) {
    res.json({ data: await cartService.clear(req.user) });
  },
};
