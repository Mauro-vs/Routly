import express from "express";

/**
 * Las rutas públicas del servicio (sin sesión): la salud y la clave pública de los QR. La gateway
 * las deja pasar sin token (moto-routes-gateway/src/config/policies.js, PUBLIC).
 */
export function systemRouter({ controller }) {
  const router = express.Router();
  router.get("/health", controller.health);
  router.get("/ready", controller.ready);
  router.get("/.well-known/jwks.json", controller.jwks);
  return router;
}
