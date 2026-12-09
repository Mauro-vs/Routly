import { Router } from "express";
import { orderController } from "../controllers/order.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorizeRoles, isAdmin } from "../middlewares/authorize.js";
import { idempotency } from "../middlewares/idempotency.js";
import { validate } from "../middlewares/validate.js";
import { ROLES } from "../models/role.model.js";
import { createOrderSchema, orderIdParamSchema } from "../schemas/order.schema.js";

// La documentación Swagger de estos endpoints se genera en src/docs/
// Los pedidos de quien tiene la sesión: todas las rutas con authenticate (sin sesión, 401). Nadie
// ve ni toca el pedido de otro (404), salvo el admin al leerlo
const router = Router();

router.use(authenticate);

// Comprar: riders y anfitriones (el admin no compra). Crear un pedido no es idempotente (repetirlo
// apartaría plazas otra vez): con Idempotency-Key se aplica una sola vez
router.post("/", authorizeRoles(ROLES.RIDER, ROLES.HOST), validate({ body: createOrderSchema }), idempotency(), orderController.create);
// "/mine" y "/expire" antes que "/:id"
router.get("/mine", orderController.mine);
router.post("/expire", isAdmin, orderController.expire);
router.get("/:id", validate({ params: orderIdParamSchema }), orderController.find);
router.patch("/:id/cancel", validate({ params: orderIdParamSchema }), orderController.cancel);

export default router;
