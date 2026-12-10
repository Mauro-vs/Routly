import { createHash, timingSafeEqual } from "node:crypto";
import { unauthorized } from "../utils/errors.js";

// Un UUID (el X-Request-Id de la gateway, que pagos reenvía). Lo que no lo sea no se registra
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Huella de tamaño fijo: timingSafeEqual exige dos buffers iguales de largo, y así comparar no
// dice nada ni del contenido ni de la longitud del secreto
const digest = (value) => createHash("sha256").update(value).digest();

/**
 * Solo el servicio de pagos: la cabecera X-Internal-Token tiene que ser INTERNAL_API_TOKEN,
 * comparada en tiempo constante (timingSafeEqual). Sin ella o con otra, 401. Deja en req.id el
 * X-Request-Id de la petición original, para seguir una compra en los registros de los dos servicios.
 */
export function internalAuth(token) {
  const expected = digest(token);
  return (req, res, next) => {
    const incoming = req.headers["x-request-id"];
    req.id = typeof incoming === "string" && UUID.test(incoming) ? incoming.toLowerCase() : null;

    const received = req.headers["x-internal-token"];
    if (typeof received !== "string" || !timingSafeEqual(digest(received), expected)) return next(unauthorized());
    next();
  };
}
