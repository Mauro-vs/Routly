import { Router } from "express";
import { z } from "zod";
import { bikeController } from "../controllers/bike.controller.js";
import { bookingController } from "../controllers/booking.controller.js";
import { profileController } from "../controllers/profile.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorizeOwnership } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate.js";
import { userRepository } from "../repositories/user.repository.js";
import { objectIdSchema } from "../schemas/common.schema.js";
import { updateOwnUserSchema } from "../schemas/user.schema.js";
import { canAccessUserResource } from "../utils/access.js";

// La documentación Swagger de estos endpoints se genera en src/docs/
// No hay endpoints para crear ni eliminar un perfil: nace y se elimina con su usuario.
// La contraseña propia se cambia en el servicio de auth (PATCH /auth/password).
const router = Router();

const userIdParamSchema = z.object({ userId: objectIdSchema });

// ABAC: el propio usuario o el admin
const ownerOrAdmin = authorizeOwnership(
  (req) => userRepository.findPlainById(req.params.userId),
  canAccessUserResource,
  "User"
);

router.use(authenticate);

// "/me" antes que "/:userId"
router.get("/me", profileController.getMe);
router.patch("/me", validate({ body: updateOwnUserSchema }), profileController.updateMe);
// Mi garaje: todas mis motos, también las privadas y las inactivas
router.get("/me/bikes", bikeController.listMine);
// Mis reservas, de la salida más próxima a la más lejana
router.get("/me/bookings", bookingController.mine);
router.get("/:userId", validate({ params: userIdParamSchema }), ownerOrAdmin, profileController.getByUserId);
router.patch(
  "/:userId",
  validate({ params: userIdParamSchema, body: updateOwnUserSchema }),
  ownerOrAdmin,
  profileController.updateByUserId
);

export default router;
