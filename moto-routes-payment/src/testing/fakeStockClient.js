import { readFileSync } from "node:fs";
import { stockUnavailable } from "../clients/stockClient.js";
import { createError, withCode } from "../utils/errors.js";

/*
 * Una API interna falsa, con la misma forma que clients/stockClient.js, para probar la saga sin la
 * API de verdad. Se construye con los ejemplos de contracts/internal-reservations.json (el mismo
 * archivo que la API comprueba contra sus respuestas reales): si alguien cambia el contrato, cambia
 * lo que devuelve este falso, y si la API deja de cumplirlo, falla su test de contrato.
 *
 * Imita a la API en lo que importa a pagos: un carrito por usuario, una reserva por orderId
 * (idempotente), y los estados held → confirmed / released. Y puede fallar a propósito:
 *
 *   fake.fillCart(userId, { lines? })   le llena el carrito (por defecto, las líneas del ejemplo)
 *   fake.fail(op, kind, { times })      op: reserve | confirm | release | holder. kind:
 *       "down"            la API no responde: 503 STOCK_UNAVAILABLE y no hace nada
 *       "timeout"         tarda más del timeout: 503 (lost) y no hace nada
 *       "lostResponse"    la hace, pero la respuesta se pierde: 503 (lost)
 *       "invalidSnapshot" la hace y devuelve una foto que no se puede guardar (para romper el paso 3)
 *       un code           la respuesta de error de ese ejemplo del contrato (CART_NOT_READY...)
 *   fake.seatsGone(orderId)             un confirm late de ese pedido dará SEATS_GONE
 *   fake.setProfile(userId, profile)    el perfil que da holder() ("Soy yo"), con los errores del
 *                                       contrato contracts/internal-holder.json si falta algo
 *   release con lines y releaseId       parcial, de una reserva pagada (reembolso de entradas)
 *   fake.calls                          todas las llamadas: { op, orderId, body, requestId }
 *   fake.reservations                   Map orderId → reserva
 */

const contract = JSON.parse(readFileSync(new URL("../../../contracts/internal-reservations.json", import.meta.url), "utf8"));
const example = (endpoint, name) => contract.endpoints[endpoint].examples.find((candidate) => candidate.name === name);
const CREATED = example("reserve", "created").response.body.data;

// El titular "Soy yo" (GET /internal/users/:id/holder): contracts/internal-holder.json
const holderContract = JSON.parse(readFileSync(new URL("../../../contracts/internal-holder.json", import.meta.url), "utf8"));
const holderExample = (name) => holderContract.endpoints.holder.examples.find((candidate) => candidate.name === name);
const HOLDER_INCOMPLETE = holderExample("PROFILE_EMPTY").response.body;
const HOLDER_NOT_FOUND = holderExample("USER_NOT_FOUND").response.body;

export const CONTRACT_LINES = Object.freeze(structuredClone(CREATED.lines));
export const CONTRACT_TOTAL_CENTS = CREATED.totalCents;

// El error de un ejemplo del contrato, como lo lanza stockClient
function contractError(endpoint, code, details) {
  const found = contract.endpoints[endpoint].examples.find((candidate) => candidate.name === code);
  if (!found) throw new Error(`The contract has no example ${endpoint}.${code}`);
  const { body, status } = found.response;
  const error = withCode(createError(body.message, status), body.code);
  if (details ?? body.details) error.details = details ?? body.details;
  error.fromStock = true;
  return error;
}

export function createFakeStockClient() {
  const carts = new Map();
  const reservations = new Map();
  const failures = { reserve: [], confirm: [], release: [], holder: [] };
  // userId → { name, email, firstName, lastName, document }: el perfil que da la API
  const profiles = new Map();
  const gone = new Set();
  const calls = [];

  // Si toca fallar: devuelve el fallo (y lo gasta) o null
  const takeFailure = (op) => {
    const next = failures[op][0];
    if (!next) return null;
    next.times--;
    if (next.times <= 0) failures[op].shift();
    return next.kind;
  };

  const lost = () => Object.assign(stockUnavailable(new Error("fake: response lost")), { lost: true });
  const clone = (value) => structuredClone(value);

  async function run(op, endpoint, orderId, body, requestId, action) {
    calls.push({ op, orderId, body: clone(body ?? {}), requestId });
    // Como una llamada de red: nunca en el mismo tick
    await new Promise((resolve) => setImmediate(resolve));
    const failure = takeFailure(op);
    if (failure === "down") throw stockUnavailable(new Error("fake: down"));
    if (failure === "timeout") throw lost();
    if (failure && failure !== "lostResponse" && failure !== "invalidSnapshot") throw contractError(endpoint, failure);
    const result = action();
    if (failure === "lostResponse") throw lost();
    if (failure === "invalidSnapshot") return { ...clone(result), lines: result.lines.map((line) => ({ ...line, unitPriceCents: -1 })) };
    return clone(result);
  }

  return {
    calls,
    reservations,
    up: true,

    fillCart(userId, { lines = CONTRACT_LINES } = {}) {
      const copy = clone(lines).map((line) => ({ ...line, releasedSeats: 0 }));
      carts.set(String(userId), { lines: copy, totalCents: copy.reduce((sum, line) => sum + line.subtotalCents, 0) });
    },

    fail(op, kind, { times = 1 } = {}) {
      failures[op].push({ kind, times });
    },

    /** El perfil de un usuario para "Soy yo": { name, email, firstName?, lastName?, document? ({ type, number }) } */
    setProfile(userId, profile) {
      profiles.set(String(userId), clone(profile));
    },

    holder(userId, { requireDocument = true } = {}, { requestId } = {}) {
      return run("holder", "holder", null, { userId, requireDocument }, requestId, () => {
        const profile = profiles.get(String(userId));
        if (!profile) {
          const error = withCode(createError(HOLDER_NOT_FOUND.message, 404), HOLDER_NOT_FOUND.code);
          error.fromStock = true;
          throw error;
        }
        // Los mismos campos y mensajes que el ejemplo PROFILE_EMPTY del contrato, solo los que falten
        const missing = [];
        if (!profile.firstName) missing.push("profile.firstName");
        if (!profile.lastName) missing.push("profile.lastName");
        if (requireDocument && !profile.document) missing.push("profile.document");
        if (missing.length > 0) {
          const error = withCode(createError(HOLDER_INCOMPLETE.message, 409), HOLDER_INCOMPLETE.code);
          error.details = HOLDER_INCOMPLETE.details.filter((detail) => missing.includes(detail.field));
          error.fromStock = true;
          throw error;
        }
        return {
          userId: String(userId),
          name: profile.name,
          email: profile.email,
          firstName: profile.firstName,
          lastName: profile.lastName,
          document: profile.document ?? null,
        };
      });
    },

    seatsGone(orderId) {
      gone.add(String(orderId));
    },

    async isUp() {
      return this.up;
    },

    reserve({ orderId, userId, expectedTotal, expiresAt }, { requestId } = {}) {
      return run("reserve", "reserve", orderId, { orderId, userId, expectedTotal, expiresAt }, requestId, () => {
        const existing = reservations.get(orderId);
        if (existing) {
          if (existing.userId !== userId) throw contractError("reserve", "ORDER_ID_TAKEN");
          return existing;
        }
        const cart = carts.get(userId);
        if (!cart) throw contractError("reserve", "CART_EMPTY");
        if (Math.round(expectedTotal * 100) !== cart.totalCents) {
          throw contractError("reserve", "CART_TOTAL_CHANGED", [{ field: "expectedTotal", message: `the cart total is now ${cart.totalCents / 100}` }]);
        }
        const reservation = {
          ...clone(CREATED),
          orderId,
          userId,
          state: "held",
          lines: cart.lines,
          totalCents: cart.totalCents,
          totalItems: cart.lines.reduce((sum, line) => sum + line.seats, 0),
          expiresAt: new Date(expiresAt).toISOString(),
        };
        reservations.set(orderId, reservation);
        carts.delete(userId);
        return reservation;
      });
    },

    confirm(orderId, { late } = {}, { requestId } = {}) {
      return run("confirm", "confirm", String(orderId), late ? { late: true } : {}, requestId, () => {
        const reservation = reservations.get(String(orderId));
        if (!reservation) throw contractError("confirm", "RESERVATION_NOT_FOUND");
        if (reservation.state === "confirmed" || reservation.state === "partially_released") return reservation;
        if (reservation.state === "released") {
          if (!late || reservation.confirmedAt) throw contractError("confirm", "RESERVATION_RELEASED");
          if (gone.has(String(orderId))) throw contractError("confirm", "SEATS_GONE");
        }
        Object.assign(reservation, { state: "confirmed", confirmedAt: new Date().toISOString(), releasedAt: null, releaseReason: null });
        return reservation;
      });
    },

    release(orderId, { reason, releaseId, lines } = {}, { requestId } = {}) {
      const body = { reason, ...(releaseId && { releaseId }), ...(lines && { lines }) };
      return run("release", "release", String(orderId), body, requestId, () => {
        const reservation = reservations.get(String(orderId));
        if (!reservation) throw contractError("release", "RESERVATION_NOT_FOUND");
        reservation.releases ??= [];
        if (lines) {
          // Parcial (reembolso de entradas sueltas): idempotente por releaseId, solo de una pagada
          if (reservation.releases.includes(releaseId)) return reservation;
          if (reservation.state !== "confirmed" && reservation.state !== "partially_released") {
            throw contractError("release", "RESERVATION_NOT_CONFIRMED");
          }
          for (const { departureId, seats } of lines) {
            const line = reservation.lines.find((candidate) => candidate.departureId === String(departureId));
            if (!line || line.releasedSeats + seats > line.seats) throw contractError("release", "RELEASE_EXCEEDS_SEATS");
          }
          for (const { departureId, seats } of lines) {
            reservation.lines.find((candidate) => candidate.departureId === String(departureId)).releasedSeats += seats;
          }
          const all = reservation.lines.every((line) => line.releasedSeats === line.seats);
          reservation.releases.push(releaseId);
          Object.assign(reservation, { state: all ? "released" : "partially_released", ...(all && { releasedAt: new Date().toISOString(), releaseReason: reason }) });
          return reservation;
        }
        if (reservation.state === "released") return reservation;
        Object.assign(reservation, {
          state: "released",
          releasedAt: new Date().toISOString(),
          releaseReason: reason,
          lines: reservation.lines.map((line) => ({ ...line, releasedSeats: reservation.state === "held" ? 0 : line.seats })),
        });
        return reservation;
      });
    },
  };
}
