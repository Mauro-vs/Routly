import { Router } from "express";
import { validate } from "../middlewares/validate.js";
import { mineQuerySchema, orderIdParamSchema } from "../schemas/order.schema.js";

// /payments/orders: los pedidos de quien tiene la sesión. El de otro, 404 (salvo el admin, al leerlo)
export function ordersRouter({ controller, authenticate }) {
  const router = Router();
  router.use(authenticate);
  // "/mine" antes que "/:id"
  router.get("/mine", validate({ query: mineQuerySchema }), controller.mine);
  router.get("/:id", validate({ params: orderIdParamSchema }), controller.find);
  router.patch("/:id/cancel", validate({ params: orderIdParamSchema }), controller.cancel);
  return router;
}
