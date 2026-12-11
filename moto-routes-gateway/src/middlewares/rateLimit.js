import { decodeJwt } from "jose";
import { ipKeyGenerator, rateLimit } from "express-rate-limit";
import { sendError } from "./errorHandler.js";
import { readCredentials } from "./gateAuth.js";

/**
 * Un límite de peticiones por IP (la de la conexión: la gateway es el borde). Al pasarse, 429 con
 * el formato común y Retry-After en segundos. En memoria: vale para una sola gateway.
 */
export function createLimiter({ name, limit, windowMs, keyGenerator }) {
  return rateLimit({
    windowMs,
    limit,
    ...(keyGenerator && { keyGenerator }),
    standardHeaders: "draft-8",
    legacyHeaders: false,
    // Cada límite cuenta aparte, aunque compartan IP
    identifier: name,
    handler(req, res) {
      req.blockedBy = `rate limit (${name})`;
      const seconds = Math.max(1, Math.ceil((req.rateLimit.resetTime - Date.now()) / 1000));
      res.setHeader("retry-after", String(seconds));
      sendError(res, 429, "Too many requests, please try again later");
    },
  });
}

// Crear un pedido: aparta plazas durante 15 minutos, así que tiene su propio límite (por IP, como los
// demás: la gateway solo comprueba el token y no reparte por usuario)
export const isCheckout = (req) => req.method === "POST" && /^\/payments\/checkout\/?$/i.test(req.path);

// El check-in del guía (escanear o teclear entradas): su propio límite, por usuario
export const isCheckIn = (req) => /^\/payments\/check-ins(\/|$)/i.test(req.path);

/**
 * La clave del límite del check-in: el sub del token (un guía con varios móviles comparte cupo y una
 * puerta con muchos guías tras la misma IP no se pisa); sin token, la IP. El token aún no está
 * comprobado (el límite va antes de la puerta, como los demás): uno falso solo consigue un 401.
 */
export function sessionOrIpKey(req) {
  const credentials = readCredentials(req);
  if (credentials?.token) {
    try {
      const { sub } = decodeJwt(credentials.token);
      if (typeof sub === "string" && sub) return `sub:${sub}`;
    } catch {
      // Un token ilegible cuenta por IP
    }
  }
  return `ip:${ipKeyGenerator(req.ip)}`;
}

// Lo que cuesta cuota de la IA: escribir los textos, el resumen de opiniones (de una experiencia o
// de un guía) y el chat. El resto de /ai (tiempo, paradas, mapa) va con el límite general
export const isCostlyAi = (req) =>
  (req.method === "POST" && /^\/ai\/chat\/?$/.test(req.path)) ||
  (req.method === "GET" && /^\/ai\/experiences\/[^/]+\/insights\/?$/.test(req.path)) ||
  (req.method === "GET" && /^\/ai\/(experiences|hosts)\/[^/]+\/reviews-summary\/?$/.test(req.path));
