import "dotenv/config";
import { createRemoteJWKSet } from "jose";
import { createApp } from "./app.js";
import { createStockClient } from "./clients/stockClient.js";
import { createStripeClient } from "./clients/stripe.js";
import { connectDB, databaseIsUp } from "./config/db.js";
import { loadConfig } from "./config/env.js";
import { loadTicketKeys } from "./config/keys.js";
import { sessionRepository } from "./repositories/session.repository.js";
import { createOrderService } from "./services/order.service.js";
import { sweepTickets } from "./services/ticket.service.js";

// Con una configuración o una clave de los QR que no valen no se arranca: lo dice y para
let config;
let ticketKeys;
try {
  config = loadConfig();
  ticketKeys = await loadTicketKeys(config.tickets);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

try {
  await connectDB(config.mongodbUri);
} catch (error) {
  console.error(error.message);
  process.exit(1);
}

// Las claves públicas de auth. jose descarga el JWKS la primera vez y lo guarda 10 minutos; con un
// kid que no conoce (clave rotada) lo vuelve a pedir, como mucho una vez cada 30 s
const sessionKeySet = createRemoteJWKSet(new URL(config.session.jwksUrl), {
  timeoutDuration: 5_000,
  cooldownDuration: 30_000,
  cacheMaxAge: 10 * 60_000,
});

const stockClient = createStockClient(config.api);
const stripe = createStripeClient(config.stripe.secretKey);
// El mismo service para las peticiones y para el barrido
const orderService = createOrderService({ stockClient, stripe });

const app = createApp({
  config,
  ticketKeys,
  sessionKeySet,
  sessions: sessionRepository,
  database: { isUp: () => databaseIsUp() },
  stockClient,
  stripe,
  services: { orders: orderService },
});

// El barrido, cada minuto: caduca los pedidos sin pagar con el plazo pasado (y suelta sus plazas en
// la API) y reintenta las liberaciones que se quedaron en release_pending. unref: no impide salir
setInterval(() => {
  orderService
    .sweep()
    .then(({ expired, released, releasePending }) => {
      if (expired || released || releasePending) console.log(`Sweep: ${expired} expired, ${released} released, ${releasePending} pending release`);
    })
    .catch((error) => console.error("Sweep failed:", error.message));
  // Y el de las entradas: no_show de las salidas terminadas y el borrado RGPD del documento a 30 días
  sweepTickets()
    .then(({ noShows, documentsErased }) => {
      if (noShows || documentsErased) console.log(`Tickets: ${noShows} no-show, ${documentsErased} document(s) erased`);
    })
    .catch((error) => console.error("Ticket sweep failed:", error.message));
}, 60 * 1000).unref();

app.listen(config.port, () => {
  console.log(`Payments server running on http://localhost:${config.port}`);
  console.log(`  Tokens checked with ${config.session.jwksUrl}`);
  console.log(`  Stock from ${config.api.url}${config.api.token ? "" : " (INTERNAL_API_TOKEN not set: /internal not available yet)"}`);
  console.log(`  QR keys: http://localhost:${config.port}/payments/.well-known/jwks.json (kid ${ticketKeys.kid.slice(0, 12)}...)`);
  console.log(`  Ticket holders: ${config.holders.pepper ? "on" : "DOCUMENT_HASH_PEPPER not set (checkout answers 503 PII_UNAVAILABLE)"}`);
  console.log(`  Stripe: ${stripe ? "on" : "STRIPE_SECRET_KEY not set (payments answer 503)"}, webhook ${config.stripe.webhookSecret ? "on" : "off (STRIPE_WEBHOOK_SECRET not set)"}`);
  if (config.swagger) console.log(`  Docs: http://localhost:${config.port}/payments/docs`);
});
