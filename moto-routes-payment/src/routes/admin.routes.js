import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { orderIdParamSchema, refundSchema } from "../schemas/order.schema.js";

// /payments/admin: solo el admin. En la fase 9, el listado, el detalle y las cifras
export function adminRouter({ orderController, paymentController, authenticate }) {
  const router = Router();
  router.use(authenticate);
  router.use(allowRoles("admin"));
  router.post("/orders/expire", orderController.expire);
  router.post("/orders/:id/refund", validate({ params: orderIdParamSchema, body: refundSchema }), paymentController.refund);
  router.post("/reconcile", paymentController.reconcile);
  return router;
}
