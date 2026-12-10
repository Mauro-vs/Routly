/**
 * El cliente de la API (moto-routes-api), por la red interna. Es la única forma que tiene este
 * servicio de tocar el stock: la API es dueña de las salidas, los carritos y las plazas apartadas.
 *
 * En la fase 1 solo sabe si la API responde (para /payments/ready). En la fase 3 se añaden las
 * llamadas a /internal/reservations (apartar, confirmar y soltar plazas), con X-Internal-Token y el
 * X-Request-Id de la petición original. Los tests usan uno falso con la misma forma.
 *
 *   url        API_INTERNAL_URL (http://localhost:3000)
 *   token      INTERNAL_API_TOKEN (todavía sin uso)
 *   timeoutMs  lo que se espera antes de darla por caída
 */
export function createStockClient({ url, timeoutMs, fetch: fetchImpl = globalThis.fetch }) {
  return {
    /** Si la API contesta a su /health a tiempo. */
    async isUp() {
      try {
        const response = await fetchImpl(`${url}/health`, { signal: AbortSignal.timeout(timeoutMs) });
        return response.ok;
      } catch {
        return false;
      }
    },
  };
}
