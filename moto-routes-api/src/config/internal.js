/*
 * La API interna (/internal): la que usa el servicio de pagos (moto-routes-payment) para apartar,
 * confirmar y soltar plazas. No pasa por la gateway (responde 404 a /internal/**): solo se llega por
 * la red interna y con el secreto compartido.
 *
 *   INTERNAL_API_TOKEN         el secreto, el mismo que en moto-routes-payment/.env, de 32 caracteres
 *                              o más. Sin él, /internal no se monta (y pagos no puede apartar plazas)
 *   RESERVATION_GRACE_MINUTES  el margen de la red de seguridad: una reserva sin confirmar se suelta
 *                              a los expiresAt + estos minutos. Por defecto 5
 *
 * Se lee al usarse (createApp y server.js), no al importar: así los tests ponen su token antes.
 */
const MIN_TOKEN_LENGTH = 32;
const DEFAULT_GRACE_MINUTES = 5;

/** Lee y comprueba la configuración a partir de unas variables de entorno. Lanza si algo no vale. */
export function internalConfigFrom(env = process.env) {
  const token = env.INTERNAL_API_TOKEN?.trim() || null;
  if (token && token.length < MIN_TOKEN_LENGTH) {
    throw new Error(`INTERNAL_API_TOKEN must be at least ${MIN_TOKEN_LENGTH} characters (see .env.example)`);
  }

  const rawGrace = env.RESERVATION_GRACE_MINUTES?.trim();
  const graceMinutes = rawGrace ? Number(rawGrace) : DEFAULT_GRACE_MINUTES;
  if (!Number.isInteger(graceMinutes) || graceMinutes < 1 || graceMinutes > 60) {
    throw new Error(`RESERVATION_GRACE_MINUTES has an invalid value: "${env.RESERVATION_GRACE_MINUTES}" (1-60)`);
  }

  return Object.freeze({ token, graceMinutes });
}
