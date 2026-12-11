import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { checkInSchema, checkInTicketParamSchema } from "../schemas/ticket.schema.js";

// /payments/check-ins: escanear o teclear una entrada, y deshacerlo (el anfitrión dueño o el admin)
export function checkInsRouter({ controller, authenticate }) {
  const router = Router();
  router.use(authenticate);
  router.use(allowRoles("host", "admin"));
  router.post("/", validate({ body: checkInSchema }), controller.checkIn);
  router.delete("/:ticketId", validate({ params: checkInTicketParamSchema }), controller.undoCheckIn);
  return router;
}
