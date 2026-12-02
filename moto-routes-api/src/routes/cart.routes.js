import { Router } from "express";
import { cartController } from "../controllers/cart.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { idempotency } from "../middlewares/idempotency.js";
import { validate } from "../middlewares/validate.js";
import { addItemSchema, itemParamSchema, updateItemSchema } from "../schemas/cart.schema.js";

// La documentación Swagger de estos endpoints se genera en src/docs/
// El carrito de quien tiene la sesión: todas las rutas con authenticate (sin sesión, 401).
// Nadie ve ni toca el carrito de otro: el service siempre busca en el del usuario de la sesión
const router = Router();

router.get("/", authenticate, cartController.find);
router.delete("/", authenticate, cartController.clear);
// Añadir no es idempotente (repetirlo suma plazas otra vez): con Idempotency-Key se aplica una sola
// vez (middlewares/idempotency.js). Cambiar, quitar y vaciar ya lo son: repetirlos deja lo mismo
router.post("/items", authenticate, validate({ body: addItemSchema }), idempotency(), cartController.addItem);
router.patch(
  "/items/:itemId",
  authenticate,
  validate({ params: itemParamSchema, body: updateItemSchema }),
  cartController.updateItem
);
router.delete("/items/:itemId", authenticate, validate({ params: itemParamSchema }), cartController.removeItem);

export default router;
