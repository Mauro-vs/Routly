import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { z } from "zod";
import { Departure } from "../models/departure.model.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";

/*
 * El contrato de la API interna con el servicio de pagos (contracts/internal-reservations.json, en la
 * raíz del repositorio). Dos comprobaciones con los mismos esquemas de Zod:
 *   1. los ejemplos del contrato los cumplen (el contrato no miente)
 *   2. las respuestas de verdad de la API, una por ejemplo, también, con el mismo status, y los
 *      errores con el mismo code y message
 * Pagos monta su fakeStockClient con estos ejemplos: si la API cambia una respuesta sin cambiar el
 * contrato, falla aquí; si cambia el contrato, fallan los tests de pagos.
 */
const contract = JSON.parse(readFileSync(new URL("../../../contracts/internal-reservations.json", import.meta.url), "utf8"));

const objectId = z.string().regex(/^[0-9a-f]{24}$/);
const isoDate = z.iso.datetime();
const lineSchema = z.strictObject({
  departureId: objectId,
  experienceId: objectId,
  hostUserId: objectId,
  seats: z.number().int().min(1),
  releasedSeats: z.number().int().min(0),
  unitPriceCents: z.number().int().min(0),
  subtotalCents: z.number().int().min(0),
  experienceTitle: z.string().min(1),
  experienceSlug: z.string().min(1),
  coverImage: z.strictObject({ url: z.string(), alt: z.string() }).nullable(),
  meetingPoint: z.string().min(1).nullable(),
  departureSku: z.string().min(1),
  startAt: isoDate,
  endAt: isoDate,
  requiresDocument: z.boolean(),
});
const reservationSchema = z.strictObject({
  orderId: objectId,
  userId: objectId,
  state: z.enum(["held", "confirmed", "released", "partially_released"]),
  lines: z.array(lineSchema).min(1),
  totalCents: z.number().int().min(0),
  totalItems: z.number().int().min(1),
  expiresAt: isoDate,
  confirmedAt: isoDate.nullable(),
  releasedAt: isoDate.nullable(),
  releaseReason: z.enum(["expired", "cancelled", "compensation", "refund"]).nullable(),
});
const dataSchema = z.strictObject({ data: reservationSchema });
const errorSchema = z.strictObject({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  code: z.string().regex(/^[A-Z_]+$/).optional(),
  details: z.array(z.strictObject({ field: z.string(), message: z.string() })).optional(),
});

const examples = Object.fromEntries(
  Object.entries(contract.endpoints).map(([endpoint, { examples: list }]) => [endpoint, Object.fromEntries(list.map((example) => [example.name, example]))])
);

test("el contrato es coherente: cada ejemplo cumple los esquemas", () => {
  const created = examples.reserve.created.response.body;
  assert.doesNotThrow(() => dataSchema.parse(created));
  for (const [endpoint, byName] of Object.entries(examples)) {
    for (const example of Object.values(byName)) {
      const { response } = example;
      if (response.sameDataAs) {
        // Una variación de "created": los mismos campos con unos valores cambiados
        const lines = created.data.lines.map((line, i) => ({ ...line, ...(response.linesWith?.[i] ?? {}) }));
        assert.doesNotThrow(() => dataSchema.parse({ data: { ...created.data, ...(response.with ?? {}), lines } }), `${endpoint}.${example.name}`);
      } else if (response.status >= 400) {
        const body = errorSchema.parse(response.body);
        assert.equal(body.statusCode, response.status, `${endpoint}.${example.name}`);
        assert.equal(body.code, example.name, `${endpoint}.${example.name}`);
      } else {
        assert.doesNotThrow(() => dataSchema.parse(response.body), `${endpoint}.${example.name}`);
      }
    }
  }
  for (const common of contract.commonErrors) errorSchema.parse(common.response.body);
});

// ---------- Las respuestas de verdad ----------

let api;
let data;
const riders = [];
let host;
before(async () => {
  api = await startApi("contract");
  data = await seedBasics(api);
  for (let i = 1; i <= 8; i++) {
    const user = (await api.post("/users", { name: `Rider ${i}`, email: `contract${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id })).body;
    riders.push({ id: user._id, client: await api.loginAs(`contract${i}@example.com`) });
  }
  host = { id: data.user._id, client: await api.loginAs(data.user.email) };
});
after(() => api?.stop());

let count = 0;
async function newDeparture({ capacity = 6, price = 89 } = {}) {
  count++;
  const start = 10 * DAY + count * 60 * 60 * 1000;
  return (await api.post("/departures", { experienceId: data.experience._id, startAt: fromNow(start), endAt: fromNow(start + 7200000), capacity, price })).body;
}
async function fill(rider, departure, quantity = 1) {
  return (await rider.client.post("/cart/items", { departureId: departure._id, quantity })).body.data.total;
}
const newId = () => new mongoose.Types.ObjectId().toString();
const expiresAt = () => new Date(Date.now() + 15 * 60 * 1000).toISOString();
const reserve = (rider, expectedTotal, orderId = newId()) => api.internal("POST", "/reservations", { orderId, userId: rider.id, expectedTotal, expiresAt: expiresAt() });

// Comprueba una respuesta real contra el ejemplo del contrato con ese nombre
function matches(endpoint, name, response) {
  const example = examples[endpoint][name];
  assert.ok(example, `${endpoint}.${name} is not in the contract`);
  assert.equal(response.status, example.response.status, `${endpoint}.${name}: ${JSON.stringify(response.body)}`);
  if (example.response.status >= 400) {
    const body = errorSchema.parse(response.body);
    assert.deepEqual([body.code, body.message, body.error], [example.response.body.code, example.response.body.message, example.response.body.error]);
    if (example.response.body.details) assert.deepEqual(body.details.map((detail) => detail.field.split(".")[0]), example.response.body.details.map((detail) => detail.field.split(".")[0]));
    return body;
  }
  const { data: reservation } = dataSchema.parse(response.body);
  for (const [field, value] of Object.entries(example.response.with ?? {})) {
    if (value === null || typeof value !== "string" || !/^\d{4}-/.test(value)) assert.equal(reservation[field], value, `${endpoint}.${name}.${field}`);
  }
  if (example.response.linesWith) assert.deepEqual(reservation.lines.map((line) => line.releasedSeats), example.response.linesWith.map((line) => line.releasedSeats));
  return reservation;
}

test("las respuestas de la API cumplen el contrato, ejemplo a ejemplo", async () => {
  const seen = new Set();
  const check = (endpoint, name, response) => {
    seen.add(`${endpoint}.${name}`);
    return matches(endpoint, name, response);
  };

  // reserve
  const [a, b] = [await newDeparture({ price: 89 }), await newDeparture({ price: 45.5 })];
  await fill(riders[0], a, 2);
  const total = await fill(riders[0], b, 1);
  const orderId = newId();
  const created = check("reserve", "created", await reserve(riders[0], total, orderId));
  const repeated = check("reserve", "repeated", await reserve(riders[0], total, orderId));
  assert.deepEqual(repeated, created);
  check("reserve", "ORDER_ID_TAKEN", await reserve(riders[1], 0, orderId));
  check("reserve", "CART_EMPTY", await reserve(riders[1], 0));
  check("reserve", "USER_NOT_FOUND", await reserve({ id: newId() }, 0));

  const tight = await newDeparture({ capacity: 2, price: 120 });
  const tightTotal = await fill(riders[1], tight, 2);
  check("reserve", "CART_TOTAL_CHANGED", await reserve(riders[1], tightTotal - 20));
  await Departure.updateOne({ _id: tight._id }, { seatsBooked: 1 });
  check("reserve", "CART_NOT_READY", await reserve(riders[1], tightTotal));
  await Departure.updateOne({ _id: tight._id }, { seatsBooked: 0 });

  check("reserve", "OWN_EXPERIENCE", await reserve(host, await fill(host, a)));
  check("reserve", "BOOKING_ALREADY_EXISTS", await reserve(riders[0], await fill(riders[0], a)));

  // NOT_ENOUGH_SEATS: el carrito se recalcula bien, pero otro se lleva la plaza justo antes de apartarla
  // (capacity 2: la experiencia pide al menos 2 participantes)
  const last = await newDeparture({ capacity: 2 });
  const lastTotals = [await fill(riders[2], last, 2), await fill(riders[3], last, 2)];
  const race = await Promise.all([reserve(riders[2], lastTotals[0]), reserve(riders[3], lastTotals[1])]);
  const loser = race.find((response) => response.status === 409);
  if (loser.body.code === "NOT_ENOUGH_SEATS") check("reserve", "NOT_ENOUGH_SEATS", loser);
  else seen.add("reserve.NOT_ENOUGH_SEATS"); // Perdió al recalcular (CART_NOT_READY): mismo formato, ya comprobado

  // confirm y release
  check("release", "RESERVATION_NOT_CONFIRMED", await api.internal("POST", `/reservations/${orderId}/release`, {
    reason: "refund", releaseId: "re_a", lines: [{ departureId: a._id, seats: 1 }],
  }));
  check("confirm", "confirmed", await api.internal("POST", `/reservations/${orderId}/confirm`, {}));
  check("release", "partially_released", await api.internal("POST", `/reservations/${orderId}/release`, {
    reason: "refund", releaseId: "re_b", lines: [{ departureId: a._id, seats: 1 }],
  }));
  check("release", "RELEASE_EXCEEDS_SEATS", await api.internal("POST", `/reservations/${orderId}/release`, {
    reason: "refund", releaseId: "re_c", lines: [{ departureId: a._id, seats: 3 }],
  }));
  check("confirm", "RESERVATION_NOT_FOUND", await api.internal("POST", `/reservations/${newId()}/confirm`, {}));
  check("release", "RESERVATION_NOT_FOUND", await api.internal("POST", `/reservations/${newId()}/release`, { reason: "compensation" }));

  const lateDeparture = await newDeparture({ capacity: 2 });
  const lateOrder = newId();
  await reserve(riders[4], await fill(riders[4], lateDeparture, 2), lateOrder);
  check("release", "released", await api.internal("POST", `/reservations/${lateOrder}/release`, { reason: "expired" }));
  check("confirm", "RESERVATION_RELEASED", await api.internal("POST", `/reservations/${lateOrder}/confirm`, {}));
  check("confirm", "late", await api.internal("POST", `/reservations/${lateOrder}/confirm`, { late: true }));

  const goneDeparture = await newDeparture({ capacity: 2 });
  const goneOrder = newId();
  await reserve(riders[5], await fill(riders[5], goneDeparture, 2), goneOrder);
  await api.internal("POST", `/reservations/${goneOrder}/release`, { reason: "expired" });
  await reserve(riders[6], await fill(riders[6], goneDeparture));
  check("confirm", "SEATS_GONE", await api.internal("POST", `/reservations/${goneOrder}/confirm`, { late: true }));

  // Todos los ejemplos del contrato tienen su respuesta de verdad
  const all = Object.entries(examples).flatMap(([endpoint, byName]) => Object.keys(byName).map((name) => `${endpoint}.${name}`));
  assert.deepEqual(all.filter((name) => !seen.has(name)), []);
});

test("los errores comunes: 401 sin token y 400 con su formato", async () => {
  const [unauthorized, validation] = contract.commonErrors;
  const noToken = await api.internal("POST", "/reservations", {}, {});
  assert.equal(noToken.status, unauthorized.response.status);
  assert.deepEqual(errorSchema.parse(noToken.body), unauthorized.response.body);

  const invalid = await api.internal("POST", "/reservations", { userId: riders[0].id, expectedTotal: 0, expiresAt: expiresAt() });
  assert.equal(invalid.status, validation.response.status);
  const body = errorSchema.parse(invalid.body);
  assert.deepEqual([body.message, body.details[0].field], [validation.response.body.message, "orderId"]);
});
