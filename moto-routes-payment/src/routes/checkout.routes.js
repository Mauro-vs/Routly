import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { requireIdempotencyKey } from "../middlewares/idempotencyKey.js";
import { validate } from "../middlewares/validate.js";
import { checkoutSchema } from "../schemas/order.schema.js";

// POST /payments/checkout: riders y anfitriones (el admin no compra: 403), con Idempotency-Key
export function checkoutRouter({ controller, authenticate }) {
  const router = Router();
  router.post("/", authenticate, allowRoles("rider", "host"), requireIdempotencyKey, validate({ body: checkoutSchema }), controller.checkout);
  return router;
}
