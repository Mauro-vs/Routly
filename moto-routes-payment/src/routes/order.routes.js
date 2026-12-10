import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { mineQuerySchema, orderIdParamSchema } from "../schemas/order.schema.js";

// /payments/orders: los pedidos de quien tiene la sesión. El de otro, 404 (salvo el admin, al leerlo)
export function ordersRouter({ controller, paymentController, authenticate }) {
  const router = Router();
  router.use(authenticate);
  // "/mine" antes que "/:id"
  router.get("/mine", validate({ query: mineQuerySchema }), controller.mine);
  router.get("/:id", validate({ params: orderIdParamSchema }), controller.find);
  router.patch("/:id/cancel", validate({ params: orderIdParamSchema }), controller.cancel);
  // Pagar con Stripe: quien compra (rider o host). Idempotentes sin cabecera: un PaymentIntent por
  // pedido, y confirmar uno ya pagado lo devuelve tal cual
  const buyers = allowRoles("rider", "host");
  router.post("/:id/intent", buyers, validate({ params: orderIdParamSchema }), paymentController.createIntent);
  router.post("/:id/confirm", buyers, validate({ params: orderIdParamSchema }), paymentController.confirm);
  return router;
}
