import { Router } from "express";
import morgan from "morgan";
import { rateLimit } from "express-rate-limit";
import { holderController } from "../controllers/holder.controller.js";
import { reservationController } from "../controllers/reservation.controller.js";
import { internalAuth } from "../middlewares/internalAuth.js";
import { validate } from "../middlewares/validate.js";
import {
  confirmReservationSchema,
  createReservationSchema,
  releaseReservationSchema,
  reservationOrderParamSchema,
} from "../schemas/reservation.schema.js";
import { holderParamSchema, holderQuerySchema } from "../schemas/holder.schema.js";
import { createError } from "../utils/errors.js";

/*
 * La API interna (/internal): solo para el servicio de pagos, por la red interna. La gateway no la
 * reparte (404) y aquí cada petición necesita X-Internal-Token (middlewares/internalAuth.js). Sin
 * INTERNAL_API_TOKEN en el .env, app.js ni la monta. El contrato está en
 * contracts/internal-reservations.json (en la raíz del repositorio), y lo comprueban los tests de
 * los dos lados.
 */

// Cada llamada en el registro con el X-Request-Id de la compra: el mismo que en la gateway y en pagos
morgan.token("request-id", (req) => req.id ?? "-");
const log = morgan("internal :method :url :status :response-time ms - :request-id");

export function internalRouter({ token, logRequests = true }) {
  const router = Router();

  if (logRequests) router.use(log);
  // Límite propio, aparte de las rutas públicas: pagos llama poco y desde una sola IP. Más de esto es
  // un bucle o alguien que ha conseguido llegar a la red interna
  router.use(
    rateLimit({
      windowMs: 60 * 1000,
      limit: 600,
      standardHeaders: "draft-8",
      legacyHeaders: false,
      handler: (req, res, next) => next(createError("Too many requests, please try again later", 429)),
    })
  );
  router.use(internalAuth(token));
  // Nada de esto se guarda en cachés
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  router.post("/reservations", validate({ body: createReservationSchema }), reservationController.create);
  router.post(
    "/reservations/:orderId/confirm",
    validate({ params: reservationOrderParamSchema, body: confirmReservationSchema }),
    reservationController.confirm
  );
  router.post(
    "/reservations/:orderId/release",
    validate({ params: reservationOrderParamSchema, body: releaseReservationSchema }),
    reservationController.release
  );
  // El titular "Soy yo" con su documento descifrado (contracts/internal-holder.json)
  router.get("/users/:userId/holder", validate({ params: holderParamSchema, query: holderQuerySchema }), holderController.get);

  return router;
}
