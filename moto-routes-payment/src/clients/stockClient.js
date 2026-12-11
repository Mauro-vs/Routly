import { createError, withCode } from "../utils/errors.js";

/*
 * El cliente de la API (moto-routes-api) por la red interna: la única forma que tiene este servicio
 * de tocar el stock (y de leer el titular "Soy yo" del perfil). La API es dueña de las salidas, los carritos y las plazas apartadas
 * (seat_reservations); aquí solo se piden cambios con el contrato de
 * contracts/internal-reservations.json (y el titular con contracts/internal-holder.json). Los tests usan testing/fakeStockClient.js, con la misma forma
 * y construido con los ejemplos de ese contrato.
 *
 * Cada llamada lleva X-Internal-Token (INTERNAL_API_TOKEN) y el X-Request-Id de la petición original,
 * y espera como mucho INTERNAL_API_TIMEOUT_MS. Todas son idempotentes en la API (por orderId, y los
 * release parciales por releaseId), así que repetir es seguro: hay UN reintento, solo si la petición
 * ni siquiera llegó (error de red). Un timeout no se reintenta aquí: lo hace el usuario con la misma
 * Idempotency-Key, o el barrido.
 *
 * Lo que devuelve o lanza:
 *   2xx                      la reserva (el data de la respuesta)
 *   4xx con code (409...)    un error con el mismo status, message, code y details de la API: el
 *                            checkout lo reenvía tal cual a la web (CART_TOTAL_CHANGED, SEATS_GONE...)
 *   el resto                 503 STOCK_UNAVAILABLE (caída, timeout, 5xx, 401 por el token, /internal
 *                            sin montar). error.lost = true si la petición pudo llegar (timeout, 5xx):
 *                            la API quizá sí la hizo
 */

export const stockUnavailable = (cause) => {
  const error = withCode(createError("The stock service is not available, please try again", 503), "STOCK_UNAVAILABLE");
  if (cause) error.cause = cause;
  return error;
};

// La petición no salió (conexión rechazada, DNS...): fetch lanza TypeError. Un timeout es AbortError/TimeoutError
const isNetworkError = (error) => error instanceof TypeError;

export function createStockClient({ url, token, timeoutMs, fetch: fetchImpl = globalThis.fetch }) {
  async function call(method, path, body, { requestId } = {}) {
    if (!token) throw stockUnavailable(new Error("INTERNAL_API_TOKEN is not set"));
    const init = () => ({
      method,
      headers: {
        "content-type": "application/json",
        "x-internal-token": token,
        ...(requestId && { "x-request-id": requestId }),
      },
      body: body === undefined ? undefined : JSON.stringify(body),
      signal: AbortSignal.timeout(timeoutMs),
    });

    let response;
    try {
      response = await fetchImpl(`${url}/internal${path}`, init());
    } catch (error) {
      if (!isNetworkError(error)) throw Object.assign(stockUnavailable(error), { lost: true });
      try {
        response = await fetchImpl(`${url}/internal${path}`, init());
      } catch (retryError) {
        throw Object.assign(stockUnavailable(retryError), { lost: !isNetworkError(retryError) });
      }
    }

    let payload = null;
    try {
      payload = await response.json();
    } catch {
      // Sin JSON: lo trata abajo como una respuesta que no se entiende
    }
    if (response.ok && payload?.data) return payload.data;

    // Un error de negocio de la API: se reenvía tal cual
    if (response.status >= 400 && response.status < 500 && response.status !== 401 && typeof payload?.code === "string") {
      const error = withCode(createError(payload.message, response.status), payload.code);
      if (payload.details) error.details = payload.details;
      error.fromStock = true;
      throw error;
    }
    throw Object.assign(stockUnavailable(new Error(`Internal API answered ${response.status}`)), { lost: response.status >= 500 });
  }

  return {
    /** Si la API contesta a su /health a tiempo (para /payments/ready). */
    async isUp() {
      try {
        const response = await fetchImpl(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
        return response.ok;
      } catch {
        return false;
      }
    },

    /** Aparta las plazas del carrito del usuario para el pedido. { orderId, userId, expectedTotal, expiresAt }. */
    reserve(body, options) {
      return call("POST", "/reservations", body, options);
    },

    /** Las plazas del pedido pasan a pagadas. late: el pago llegó con el pedido ya caducado. */
    confirm(orderId, { late } = {}, options) {
      return call("POST", `/reservations/${orderId}/confirm`, late ? { late: true } : {}, options);
    },

    /** Devuelve las plazas. { reason, releaseId?, lines? }: sin lines, todas. */
    release(orderId, body, options) {
      return call("POST", `/reservations/${orderId}/release`, body, options);
    },

    /**
     * El titular "Soy yo" (contracts/internal-holder.json): nombre visible, correo, nombre legal y el
     * documento descifrado ({ type, number } o null). requireDocument: false si la compra no lo pide.
     * Sin lo que haga falta, 409 PROFILE_INCOMPLETE con los campos en details (se reenvía tal cual).
     */
    holder(userId, { requireDocument = true } = {}, options) {
      return call("GET", `/users/${userId}/holder?requireDocument=${requireDocument}`, undefined, options);
    },
  };
}
