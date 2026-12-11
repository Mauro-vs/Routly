import { z } from "zod";

/*
 * La configuración del servicio de pagos, leída del entorno (.env) y comprobada con Zod al arrancar:
 * mejor fallar aquí que en el primer cobro. Todo tiene un valor por defecto que vale en desarrollo;
 * la clave de los QR sale de keys/tickets-private.pem (npm run keys) si no llega por el entorno.
 */

const optionalText = z
  .string()
  .trim()
  .optional()
  .transform((value) => value || null);

const booleanText = z
  .enum(["true", "false"])
  .optional()
  .transform((value) => (value === undefined ? undefined : value === "true"));

const url = z
  .url({ protocol: /^https?$/ })
  // Sin barra final: se le añade la ruta tal cual
  .transform((value) => value.replace(/\/+$/, ""));

const envSchema = z.object({
  NODE_ENV: z.enum(["development", "production", "test"]).default("development"),
  PORT: z.coerce.number().int().min(1).max(65_535).default(3003),
  // Número de proxies delante. 1 con la gateway: la IP y el protocolo del cliente, y la comprobación
  // CSRF de la cookie acepta https://routly.localhost:4000. 0 si nadie va delante
  TRUST_PROXY: z.coerce.number().int().min(0).default(0),
  // La misma base de datos que la API y auth, como replica set: el pedido se guarda en una transacción
  MONGODB_URI: z.string().trim().min(1).default("mongodb://localhost:27017/moto_routes?replicaSet=rs0"),

  // Orígenes del panel y la web, separados por comas: CORS en producción y la comprobación CSRF
  CORS_ORIGIN: z.string().default(""),

  // La sesión: el token lo firma auth (RS256) y aquí se comprueba con su JWKS. En producción,
  // AUTH_JWKS_URL es obligatoria
  AUTH_JWKS_URL: url.optional(),
  JWT_ISSUER: z.string().trim().min(1).default("routly-auth"),
  JWT_AUDIENCE: z.string().trim().min(1).default("routly"),
  // El nombre de la cookie de sesión: routly_session o, con Secure, __Secure-routly_session.
  // Tiene que ser el mismo valor que en auth y la API
  COOKIE_SECURE: booleanText,

  // La API, por la red interna: apartar, confirmar y soltar plazas (/internal) y su /health
  API_INTERNAL_URL: url.default("http://localhost:3000"),
  // El secreto compartido con la API para /internal (X-Internal-Token). El mismo en los dos .env
  INTERNAL_API_TOKEN: optionalText.refine((value) => value === null || value.length >= 32, {
    message: "must be at least 32 characters (e.g. node -e \"console.log(crypto.randomBytes(32).toString('hex'))\")",
  }),
  // Lo que se espera a la API interna antes de darla por caída
  INTERNAL_API_TIMEOUT_MS: z.coerce.number().int().min(100).max(60_000).default(5_000),

  // Minutos que un pedido sin pagar tiene sus plazas apartadas. Pasado ese tiempo, el barrido lo
  // caduca y suelta las plazas en la API
  ORDER_HOLD_MINUTES: z.coerce.number().int().min(1).max(60).default(15),

  // Stripe (se mueven desde la API). La secreta (sk_test_... en pruebas) nunca llega a la web; sin
  // ella el servicio arranca igual, pero cobrar responde 503 PAYMENTS_UNAVAILABLE. El secreto del
  // webhook (whsec_...) firma los avisos de Stripe; sin él, el webhook responde 503
  STRIPE_SECRET_KEY: optionalText,
  STRIPE_WEBHOOK_SECRET: optionalText,
  // Cuántas horas mira atrás la reconciliación con Stripe (npm run reconcile y el endpoint del admin)
  RECONCILE_HOURS: z.coerce.number().int().min(1).max(24 * 30).default(48),

  // La clave Ed25519 que firma los QR de las entradas. En producción, por el entorno (PEM con \n
  // escapados si hace falta); en desarrollo, el archivo que crea npm run keys
  TICKET_PRIVATE_KEY: optionalText,
  TICKET_PRIVATE_KEY_FILE: z.string().trim().default("keys/tickets-private.pem"),
  // Al rotar: la pública anterior sigue en el JWKS hasta que caducan sus QR
  TICKET_PREVIOUS_PUBLIC_KEY_FILE: optionalText,

  // El secreto de la huella del documento de los titulares (HMAC-SHA256): con él se detecta el mismo
  // documento dos veces en una salida sin guardar el número. Sin él, comprar con titulares da 503
  // PII_UNAVAILABLE. Si cambia, las huellas viejas ya no coinciden con las nuevas
  DOCUMENT_HASH_PEPPER: optionalText.refine((value) => value === null || value.length >= 32, {
    message: "must be at least 32 characters (e.g. node -e \"console.log(crypto.randomBytes(32).toString('hex'))\")",
  }),
});

const splitList = (value) =>
  value
    .split(",")
    .map((item) => item.trim())
    .filter(Boolean);

const fail = (problems) => new Error(`Invalid configuration in .env:\n  ${problems.join("\n  ")}`);

/** Lee y comprueba la configuración. Lanza un Error legible si algo no vale. */
export function loadConfig(env = process.env) {
  const result = envSchema.safeParse(env);
  if (!result.success) {
    throw fail(result.error.issues.map((issue) => `${issue.path.join(".")}: ${issue.message}`));
  }
  const config = result.data;
  const isProduction = config.NODE_ENV === "production";

  if (isProduction && !config.AUTH_JWKS_URL) throw fail(["AUTH_JWKS_URL: is required in production"]);
  if (isProduction && !config.INTERNAL_API_TOKEN) throw fail(["INTERNAL_API_TOKEN: is required in production"]);
  if (isProduction && !config.DOCUMENT_HASH_PEPPER) throw fail(["DOCUMENT_HASH_PEPPER: is required in production"]);

  const secureCookie = config.COOKIE_SECURE ?? isProduction;

  return Object.freeze({
    env: config.NODE_ENV,
    port: config.PORT,
    trustProxy: config.TRUST_PROXY,
    mongodbUri: config.MONGODB_URI,
    corsOrigins: Object.freeze(splitList(config.CORS_ORIGIN)),
    session: Object.freeze({
      jwksUrl: config.AUTH_JWKS_URL ?? "http://localhost:3002/auth/.well-known/jwks.json",
      issuer: config.JWT_ISSUER,
      audience: config.JWT_AUDIENCE,
      cookieName: secureCookie ? "__Secure-routly_session" : "routly_session",
    }),
    api: Object.freeze({
      url: config.API_INTERNAL_URL,
      token: config.INTERNAL_API_TOKEN,
      timeoutMs: config.INTERNAL_API_TIMEOUT_MS,
    }),
    orders: Object.freeze({ holdMinutes: config.ORDER_HOLD_MINUTES }),
    stripe: Object.freeze({
      secretKey: config.STRIPE_SECRET_KEY,
      webhookSecret: config.STRIPE_WEBHOOK_SECRET,
      reconcileHours: config.RECONCILE_HOURS,
    }),
    tickets: Object.freeze({
      privateKey: config.TICKET_PRIVATE_KEY?.replace(/\\n/g, "\n") ?? null,
      privateKeyFile: config.TICKET_PRIVATE_KEY_FILE,
      previousPublicKeyFile: config.TICKET_PREVIOUS_PUBLIC_KEY_FILE,
    }),
    holders: Object.freeze({ pepper: config.DOCUMENT_HASH_PEPPER }),
    swagger: !isProduction,
  });
}
