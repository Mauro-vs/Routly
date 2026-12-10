import { randomUUID } from "node:crypto";

// Un UUID (cualquier versión). Lo que no lo sea se cambia: no se registra texto libre del cliente
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/**
 * X-Request-Id: el mismo identificador que puso la gateway, en el registro de este servicio, en la
 * respuesta y (desde la fase 3) en las llamadas a /internal de la API y en la metadata de Stripe.
 * Así una compra se sigue de punta a punta. Sin gateway delante (o con uno que no vale), se crea.
 */
export function requestId(req, res, next) {
  const incoming = req.headers["x-request-id"];
  req.id = typeof incoming === "string" && UUID.test(incoming) ? incoming.toLowerCase() : randomUUID();
  res.setHeader("X-Request-Id", req.id);
  next();
}
