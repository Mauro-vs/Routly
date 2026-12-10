import { errors as joseErrors, jwtVerify } from "jose";
import { createError, forbidden, unauthorized } from "../utils/errors.js";

/*
 * La sesión, comprobada igual que en la API (moto-routes-api/src/middlewares/authenticate.js):
 * el token lo firma auth (RS256) y aquí se comprueba con su JWKS, y además que no se haya cerrado
 * (lista negra) y que el usuario y su rol sigan activos con el mismo tokenVersion. Así desactivar a
 * alguien o cambiarle la contraseña le cierra también los pagos al momento.
 */

// El algoritmo es fijo: ni "none" ni HS256 (el ataque de firmar con la clave pública como secreto)
const ALGORITHM = "RS256";
// Margen para relojes un poco desfasados entre este servicio y auth
const CLOCK_TOLERANCE_SECONDS = 30;

// Las tres partes de un JWT en base64url
const JWT = String.raw`[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]+\.[A-Za-z0-9\-_]*`;
const BEARER = new RegExp(`^Bearer (${JWT})$`, "i");
const COOKIE_TOKEN = new RegExp(`^${JWT}$`);

// Lo que solo lee no cambia nada: no hace falta comprobar de dónde viene
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

// Los fallos que son culpa del token. Cualquier otro (el JWKS no se puede descargar) no dice nada de él
const INVALID_TOKEN_ERRORS = new Set([
  "ERR_JWT_INVALID",
  "ERR_JWT_CLAIM_VALIDATION_FAILED",
  "ERR_JWS_INVALID",
  "ERR_JWS_SIGNATURE_VERIFICATION_FAILED",
  "ERR_JOSE_ALG_NOT_ALLOWED",
  "ERR_JOSE_NOT_SUPPORTED",
  "ERR_JWKS_NO_MATCHING_KEY",
  "ERR_JWKS_MULTIPLE_MATCHING_KEYS",
]);

const OBJECT_ID = /^[0-9a-f]{24}$/i;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

// Lo que tiene que traer un token de auth: si falta algo, no es válido
const isValidPayload = (payload) =>
  OBJECT_ID.test(payload?.sub) && typeof payload.role === "string" && Number.isInteger(payload.tv) && UUID.test(payload.jti);

// http://localhost:4200, http://127.0.0.1:3000...
const LOCAL_ORIGIN = /^https?:\/\/(localhost|127\.0\.0\.1|\[::1\])(:\d+)?$/;

/** Una cookie de la cabecera Cookie ("a=1; b=2"). Sin cookie-parser: no hace falta más. */
export function readCookie(req, name) {
  for (const part of (req.headers.cookie ?? "").split(";")) {
    const separator = part.indexOf("=");
    if (separator === -1 || part.slice(0, separator).trim() !== name) continue;
    try {
      return decodeURIComponent(part.slice(separator + 1).trim());
    } catch {
      return undefined;
    }
  }
  return undefined;
}

/**
 * Crea authenticate. Todo llega por parámetro para que los tests usen un JWKS y unos usuarios en
 * memoria:
 *   keySet       las claves de auth (createRemoteJWKSet en server.js, createLocalJWKSet en los tests)
 *   session      { issuer, audience, cookieName } de config/env.js
 *   sessions     el repositorio de solo lectura: findUser(id), isRevoked(jti)
 *   corsOrigins  los orígenes aceptados para la comprobación CSRF de la cookie
 *
 * Deja en req.user { id, email, name, role }, con el rol leído de la base de datos (no el del token).
 * Cualquier fallo de la sesión es el mismo 401 "Authentication required"; el JWKS caído, 503.
 */
export function createAuthenticate({ keySet, session, sessions, corsOrigins = [], isProduction = false }) {
  const isAllowedOrigin = (req) => {
    const origin = req.headers.origin;
    // Sin Origin (Postman, curl, tests) no se puede saber de dónde viene: SameSite=Strict ya impide
    // que otra web mande la cookie
    if (!origin) return true;
    // Con TRUST_PROXY, protocolo y host son los que vio el proxy (X-Forwarded-Proto y -Host)
    if (origin === `${req.protocol}://${req.host}`) return true;
    if (corsOrigins.includes(origin)) return true;
    return !isProduction && LOCAL_ORIGIN.test(origin);
  };

  // Manda la cabecera Authorization si viene (Swagger, Postman, tests); si no, la cookie de sesión
  const readCredentials = (req) => {
    const header = req.headers.authorization;
    if (header) {
      const match = BEARER.exec(header.trim());
      if (!match) throw unauthorized("TOKEN_INVALID");
      return { token: match[1], fromCookie: false };
    }
    const cookie = readCookie(req, session.cookieName);
    if (cookie === undefined) return null;
    if (!COOKIE_TOKEN.test(cookie)) throw unauthorized("TOKEN_INVALID");
    return { token: cookie, fromCookie: true };
  };

  const verify = async (token) => {
    let payload;
    try {
      ({ payload } = await jwtVerify(token, keySet, {
        algorithms: [ALGORITHM],
        issuer: session.issuer,
        audience: session.audience,
        requiredClaims: ["exp", "sub", "jti"],
        clockTolerance: CLOCK_TOLERANCE_SECONDS,
      }));
    } catch (error) {
      if (error instanceof joseErrors.JWTExpired) throw unauthorized("TOKEN_EXPIRED");
      if (INVALID_TOKEN_ERRORS.has(error?.code)) throw unauthorized("TOKEN_INVALID");
      console.error(`Cannot check the token: JWKS not available (${error.message})`);
      throw createError("Authentication service unavailable", 503);
    }
    if (!isValidPayload(payload)) throw unauthorized("TOKEN_INVALID");
    return payload;
  };

  return async function authenticate(req, res, next) {
    const credentials = readCredentials(req);
    if (!credentials) throw unauthorized();

    if (credentials.fromCookie && !SAFE_METHODS.has(req.method) && !isAllowedOrigin(req)) {
      throw createError("Request origin not allowed", 403);
    }

    const payload = await verify(credentials.token);
    const [user, revoked] = await Promise.all([sessions.findUser(payload.sub), sessions.isRevoked(payload.jti)]);

    if (revoked || !user || !user.isActive || !user.role?.isActive || user.tokenVersion !== payload.tv) {
      throw unauthorized("TOKEN_INVALID");
    }

    req.user = { id: user.id, email: user.email, name: user.name, role: user.role.name };
    next();
  };
}

/**
 * RBAC: deja pasar solo a los roles indicados. Va siempre después de authenticate.
 * Uso: router.post("/checkout", authenticate, allowRoles("rider", "host"), ...)
 */
export function allowRoles(...roles) {
  return (req, res, next) => {
    if (!req.user) return next(unauthorized());
    if (!roles.includes(req.user.role)) return next(forbidden());
    next();
  };
}
