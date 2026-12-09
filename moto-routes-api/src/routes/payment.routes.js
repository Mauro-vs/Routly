import { Router } from "express";
import { z } from "zod";
import { paymentController } from "../controllers/payment.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorizeRoles } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate.js";
import { ROLES } from "../models/role.model.js";
import { objectIdSchema } from "../schemas/common.schema.js";

// La documentación Swagger de estos endpoints se genera en src/docs/
// Pagar con Stripe el pedido de la sesión: riders y anfitriones, como al crearlo. El pedido de
// otro es un 404. Los dos son idempotentes sin cabecera: un PaymentIntent por pedido, y confirmar
// un pedido ya pagado lo devuelve tal cual
const router = Router();

const orderParamSchema = z.object({ orderId: objectIdSchema });
const buyers = authorizeRoles(ROLES.RIDER, ROLES.HOST);

router.use(authenticate);

router.post("/:orderId/intent", buyers, validate({ params: orderParamSchema }), paymentController.createIntent);
router.post("/:orderId/confirm", buyers, validate({ params: orderParamSchema }), paymentController.confirm);

export default router;
