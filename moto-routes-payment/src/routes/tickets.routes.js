import { Router } from "express";
import { allowRoles } from "../middlewares/authenticate.js";
import { validate } from "../middlewares/validate.js";
import { changeHolderSchema, myTicketsQuerySchema, ticketIdParamSchema } from "../schemas/ticket.schema.js";

// /payments/tickets: mis entradas (las que compré y las que están a mi nombre) y cambiar el titular
export function ticketsRouter({ controller, authenticate }) {
  const router = Router();
  router.use(authenticate);
  // "/mine" antes que "/:id"
  router.get("/mine", validate({ query: myTicketsQuerySchema }), controller.mine);
  router.get("/:id", validate({ params: ticketIdParamSchema }), controller.find);
  // Solo quien compró (rider o host): el admin no compra
  router.patch("/:id/holder", allowRoles("rider", "host"), validate({ params: ticketIdParamSchema, body: changeHolderSchema }), controller.changeHolder);
  return router;
}
