import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { departureParamSchema } from "../schemas/ticket.schema.js";

// /payments/host: las salidas del guía y su lista de asistentes (el anfitrión dueño o el admin)
export function hostRouter({ controller, authenticate }) {
  const router = Router();
  router.use(authenticate);
  router.use(allowRoles("host", "admin"));
  router.get("/departures", controller.departures);
  router.get("/departures/:departureId/attendees", validate({ params: departureParamSchema }), controller.attendees);
  return router;
}
