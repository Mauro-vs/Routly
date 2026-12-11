import { STATUS_CODES } from "node:http";
import { ZodError } from "zod";
import { createError } from "../utils/errors.js";

// El mismo formato de error que la API, auth y la IA: { statusCode, error, message, code?, details? }

export function notFoundHandler(req, res, next) {
  next(createError(`Endpoint ${req.method} ${req.originalUrl} not found`, 404));
}

// Un issue de Zod como { field, message }. Nunca se devuelve issue.input (puede ser un documento)
function zodDetails(issue) {
  const field = issue.path.join(".") || "body";
  if (issue.code === "unrecognized_keys") {
    return issue.keys.map((key) => {
      const name = [...issue.path, key].join(".");
      return { field: name, message: `${name} is not allowed` };
    });
  }
  if (issue.code === "custom") return [{ field, message: issue.message }];
  if (issue.input === undefined) return [{ field, message: `${field} is required` }];

  const isString = issue.origin === "string";
  let rule;
  switch (issue.code) {
    case "invalid_type":
      rule = `must be a valid ${issue.expected}`;
      break;
    case "invalid_value":
      rule = `must be one of: ${issue.values.join(", ")}`;
      break;
    case "too_small":
      rule = isString
        ? issue.minimum === 1
          ? "cannot be empty"
          : `must be at least ${issue.minimum} characters`
        : `must be greater than ${issue.inclusive === false ? "" : "or equal to "}${issue.minimum}`;
      break;
    case "too_big":
      rule = isString
        ? `must be at most ${issue.maximum} characters`
        : `must be less than ${issue.inclusive === false ? "" : "or equal to "}${issue.maximum}`;
      break;
    case "invalid_format":
      rule = "has an invalid format";
      break;
    default:
      rule = "is invalid";
  }
  return [{ field, message: `${field} ${rule}` }];
}

function normalizeError(err) {
  if (err instanceof ZodError) {
    // Un refine con su code (INVALID_DOCUMENT...): sale como en la API, para que la web lo distinga
    const code = err.issues.find((issue) => issue.code === "custom" && issue.params?.code)?.params.code;
    return { statusCode: 400, message: "Validation failed", details: err.issues.flatMap(zodDetails), code };
  }
  if (err?.name === "CastError") {
    return { statusCode: 400, message: err.kind === "ObjectId" ? "Invalid ID format" : `Invalid value for ${err.path}` };
  }
  if (err?.type === "entity.too.large") return { statusCode: 413, message: `Request body is larger than ${err.limit} bytes` };
  if (err?.type === "entity.parse.failed") return { statusCode: 400, message: "Malformed JSON in request body" };

  // Errores propios (utils/errors.js) y los 4xx de Express. El code solo sale en los 401 y en los
  // marcados con withCode: otros errores traen code internos (ECONNABORTED...) que no deben salir
  if (Number.isInteger(err?.status) && err.status >= 400 && err.status < 500) {
    const code = (err.status === 401 || err.publicCode) && typeof err.code === "string" ? err.code : undefined;
    // extra: datos de más para el cliente en un error con code (checkedInAt de ALREADY_CHECKED_IN...)
    return { statusCode: err.status, message: err.message, details: err.details, code, extra: err.publicCode ? err.extra : undefined };
  }

  // Algo de lo que depende el servicio no responde (el JWKS de auth, la API interna) o falla
  // (Stripe): el cliente puede reintentar, y no debe cerrar la sesión como con un 401
  if (err?.status === 502 || err?.status === 503) {
    return { statusCode: err.status, message: err.message, code: err.publicCode ? err.code : undefined };
  }

  return { statusCode: 500, message: "Internal server error" };
}

export function errorHandler(err, req, res, next) {
  const { statusCode, message, details, code, extra } = normalizeError(err);

  // La traza solo en el servidor, nunca en la respuesta. Con el id de la petición para seguirla
  if (statusCode >= 500) console.error(`[${req.id ?? "-"}]`, err);

  // RFC 6750: un 401 dice cómo autenticarse; si había token pero no sirve, lo indica
  if (statusCode === 401) res.set("WWW-Authenticate", code ? 'Bearer error="invalid_token"' : "Bearer");

  res.status(statusCode).json({
    statusCode,
    error: STATUS_CODES[statusCode],
    message,
    ...(code && { code }),
    ...(details && { details }),
    ...extra,
  });
}
