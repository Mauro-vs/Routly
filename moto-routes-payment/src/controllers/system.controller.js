/**
 * Lo que no es de ningún pedido: la salud del servicio y la clave pública de los QR. Fábrica, como
 * todos los controllers: recibe lo que necesita y devuelve los handlers, sin try/catch (Express 5
 * manda al errorHandler lo que lancen).
 */
export function createSystemController({ ticketKeys, database, stockClient }) {
  return {
    health(req, res) {
      res.json({ ok: true });
    },

    /**
     * Listo para cobrar: MongoDB responde y la API interna también (sin ella no se pueden apartar
     * plazas). 200 si todo va, 503 con el estado de cada uno si no.
     */
    async ready(req, res) {
      const [db, api] = await Promise.all([database.isUp(), stockClient.isUp()]);
      const ok = db && api;
      res
        .status(ok ? 200 : 503)
        .set("Cache-Control", "no-store")
        .json({ ok, checks: { database: db ? "up" : "down", api: api ? "up" : "down" } });
    },

    // La clave pública con la que se comprueba un QR, también sin conexión. Se puede cachear
    jwks(req, res) {
      res.set("Cache-Control", "public, max-age=300").json(ticketKeys.jwks);
    },
  };
}
