import { Router } from "express";
import { bookingController } from "../controllers/booking.controller.js";
import { authenticate } from "../middlewares/authenticate.js";
import { authorizeRoles } from "../middlewares/authorize.js";
import { validate } from "../middlewares/validate.js";
import { ROLES } from "../models/role.model.js";
import { bookingListQuery } from "../schemas/order.schema.js";

// La documentación Swagger de estos endpoints se genera en src/docs/
// El listado de reservas del panel: el admin ve todas y el anfitrión las de sus experiencias. Las
// mías, para la web, están en GET /api/profile/me/bookings
const router = Router();

router.use(authenticate);

router.get("/", authorizeRoles(ROLES.HOST, ROLES.ADMIN), validate({ query: bookingListQuery.schema }), bookingController.list);

export default router;
