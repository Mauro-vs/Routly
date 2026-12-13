import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { orderIdParamSchema, refundSchema, salesExportQuerySchema, salesQuerySchema, salesStatsQuerySchema } from "../schemas/order.schema.js";

// /payments/admin: solo el admin. Las ventas (fase 9: listado, CSV, cifras y detalle), reembolsar,
// el barrido y la reconciliación
export function adminRouter({ orderController, paymentController, salesController, authenticate }) {
  const router = Router();
  router.use(authenticate);
  router.use(allowRoles("admin"));
  // "/orders.csv", "/orders/stats" y "/orders/expire" antes que "/orders/:id"
  router.get("/orders", validate({ query: salesQuerySchema }), salesController.list);
  router.get("/orders.csv", validate({ query: salesExportQuerySchema }), salesController.exportCsv);
  router.get("/orders/stats", validate({ query: salesStatsQuerySchema }), salesController.stats);
  router.post("/orders/expire", orderController.expire);
  router.get("/orders/:id", validate({ params: orderIdParamSchema }), salesController.detail);
  router.post("/orders/:id/refund", validate({ params: orderIdParamSchema, body: refundSchema }), paymentController.refund);
  router.post("/reconcile", paymentController.reconcile);
  return router;
}
