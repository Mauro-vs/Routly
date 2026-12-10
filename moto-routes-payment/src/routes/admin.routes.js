import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";

// /payments/admin: solo el admin. En la fase 9, el listado, el detalle, los reembolsos y las cifras
export function adminRouter({ orderController, authenticate }) {
  const router = Router();
  router.use(authenticate);
  router.use(allowRoles("admin"));
  router.post("/orders/expire", orderController.expire);
  return router;
}
