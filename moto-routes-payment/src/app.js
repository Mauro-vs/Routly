import cors from "cors";
import express from "express";
import helmet from "helmet";
import morgan from "morgan";
import swaggerUi from "swagger-ui-express";
import { createCheckoutController } from "./controllers/checkout.controller.js";
import { createOrderController } from "./controllers/order.controller.js";
import { createPaymentController } from "./controllers/payment.controller.js";
import { createSalesController } from "./controllers/sales.controller.js";
import { createSystemController } from "./controllers/system.controller.js";
import { createTicketController } from "./controllers/ticket.controller.js";
import { buildOpenApi } from "./docs/openapi.js";
import { createAuthenticate } from "./middlewares/authenticate.js";
import { errorHandler, notFoundHandler } from "./middlewares/errorHandler.js";
import { requestId } from "./middlewares/requestId.js";
import { adminRouter } from "./routes/admin.routes.js";
import { checkoutRouter } from "./routes/checkout.routes.js";
import { ordersRouter } from "./routes/order.routes.js";
import { systemRouter } from "./routes/system.routes.js";
import { checkInsRouter } from "./routes/checkIns.routes.js";
import { hostRouter } from "./routes/host.routes.js";
import { ticketsRouter } from "./routes/tickets.routes.js";
import { webhookRouter } from "./routes/webhook.routes.js";
import { createCheckoutService } from "./services/checkout.service.js";
import { createOrderService } from "./services/order.service.js";
import { createPaymentService } from "./services/payment.service.js";
import { createSalesService } from "./services/sales.service.js";
import { createTicketService } from "./services/ticket.service.js";

// Cada línea del registro con el id de la petición: el mismo que en la gateway y en la API
morgan.token("id", (req) => req.id);
const LOG_FORMAT = ":method :url :status :response-time ms - :id";

/**
 * Monta el servicio de pagos. La usan server.js (que solo conecta y arranca) y los tests, así que
 * los tests prueban la misma app que se ejecuta.
 *
 * Todo lo de fuera llega por parámetro, para cambiarlo por un falso en los tests:
 *   config         config/env.js
 *   ticketKeys     la clave de los QR (config/keys.js)
 *   sessionKeySet  las claves públicas de auth (su JWKS) para comprobar la sesión
 *   sessions       usuarios, roles y lista negra, de solo lectura (repositories/session.repository.js)
 *   database       { isUp() } para /payments/ready
 *   stockClient    la API interna (clients/stockClient.js); en los tests, testing/fakeStockClient.js
 *   stripe         el cliente de Stripe (clients/stripe.js) o null sin clave; en los tests,
 *                  testing/fakeStripe.js
 *   services       opcional: { checkout, orders, payments, tickets } ya creados (server.js usa los mismos
 *                  para el barrido y la reconciliación)
 *
 * Cómo sigue una petición: routes (URL, sesión y validación) → controllers (fábricas, sin
 * try/catch) → services (las reglas) → repositories (las consultas) → models.
 */
export function createApp({ config, ticketKeys, sessionKeySet, sessions, database, stockClient, stripe = null, services = {} }) {
  const isProduction = config.env === "production";
  const authenticate = createAuthenticate({
    keySet: sessionKeySet,
    session: config.session,
    sessions,
    corsOrigins: config.corsOrigins,
    isProduction,
  });

  const app = express();
  // Detrás de la gateway: la IP, el protocolo y el host del cliente (CSRF de la cookie)
  app.set("trust proxy", config.trustProxy === 0 ? false : config.trustProxy);
  app.disable("x-powered-by");

  app.use(requestId);
  app.use(
    helmet({
      contentSecurityPolicy: {
        directives: { frameAncestors: ["'none'"], upgradeInsecureRequests: isProduction ? [] : null },
      },
      xFrameOptions: { action: "deny" },
      strictTransportSecurity: isProduction,
    })
  );
  // En producción, solo los orígenes de CORS_ORIGIN y con credenciales (la cookie). En desarrollo la
  // web y el panel llegan por su proxy o por la gateway (mismo origen)
  app.use(
    cors({
      origin: isProduction ? [...config.corsOrigins] : "*",
      methods: ["GET", "POST", "PATCH", "DELETE"],
      credentials: isProduction,
      exposedHeaders: ["X-Request-Id", "Idempotent-Replayed", "X-Total-Count", "X-Page", "X-Limit", "X-Truncated", "Content-Disposition"],
    })
  );
  if (config.env !== "test") app.use(morgan(LOG_FORMAT));

  const orderService = services.orders ?? createOrderService({ stockClient, stripe });
  const paymentService =
    services.payments ??
    createPaymentService({ stripe, orderService, webhookSecret: config.stripe.webhookSecret, reconcileHours: config.stripe.reconcileHours });
  const paymentController = createPaymentController({ paymentService, isTest: config.env === "test" });

  // El webhook de Stripe lee el body en bruto para comprobar su firma: va ANTES de express.json
  app.use("/payments/webhook", webhookRouter({ controller: paymentController }));
  app.use(express.json({ limit: "20kb" }));

  const system = createSystemController({ ticketKeys, database, stockClient });
  // El /health de la raíz es el que pregunta /gateway/ready, como en los demás servicios
  app.get("/health", system.health);

  // Todo cuelga de /payments, como la API de /api y auth de /auth: la gateway reparte por prefijo
  const router = express.Router();
  app.use("/payments", router);

  router.use(systemRouter({ controller: system }));

  if (config.swagger) {
    const spec = buildOpenApi();
    router.get("/docs.json", (req, res) => res.json(spec));
    router.use("/docs", swaggerUi.serve, swaggerUi.setup(spec, { customSiteTitle: "Routly Payments" }));
  }

  // Nada de lo que lleva pedidos, entradas o datos de titulares se guarda en cachés
  router.use((req, res, next) => {
    res.set("Cache-Control", "no-store");
    next();
  });

  // Los routers con sesión, cada uno con su authenticate en la ruta, como en la API (el test de
  // políticas de la gateway los lee de aquí)
  const checkoutService = services.checkout ?? createCheckoutService({ stockClient, config });
  const checkoutController = createCheckoutController({ checkoutService });
  const orderController = createOrderController({ orderService });
  router.use("/checkout", checkoutRouter({ controller: checkoutController, authenticate }));
  router.use("/orders", ordersRouter({ controller: orderController, paymentController, authenticate }));
  const salesController = createSalesController({ salesService: createSalesService() });
  router.use("/admin", adminRouter({ orderController, paymentController, salesController, authenticate }));
  const ticketService = services.tickets ?? createTicketService({ ticketKeys, stockClient, config });
  const ticketController = createTicketController({ ticketService });
  router.use("/tickets", ticketsRouter({ controller: ticketController, authenticate }));
  router.use("/host", hostRouter({ controller: ticketController, authenticate }));
  router.use("/check-ins", checkInsRouter({ controller: ticketController, authenticate }));

  // Lo demás de /payments pide sesión, como dice la gateway: sin ella, 401; con ella, 404
  router.use(authenticate);

  app.use(notFoundHandler);
  app.use(errorHandler);
  return app;
}
