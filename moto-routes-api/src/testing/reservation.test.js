import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import { internalConfigFrom } from "../config/internal.js";
import { Departure } from "../models/departure.model.js";
import { SeatReservation } from "../models/seatReservation.model.js";
import { checkIntegrity } from "../services/integrity.service.js";
import { reservationService } from "../services/reservation.service.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";

// Pagos, fase 2: la API interna de plazas (/internal/reservations) que usa el servicio de pagos
let api;
let data;
const riders = [];
// Los veinte de la carrera por las últimas plazas, aparte: los que pierden se quedan con el carrito lleno
const racers = [];
let host;
before(async () => {
  api = await startApi("reservation");
  data = await seedBasics(api);
  for (let i = 1; i <= 40; i++) {
    const user = (await api.post("/users", { name: `Rider ${i}`, email: `res${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id })).body;
    (i <= 20 ? riders : racers).push({ id: user._id, client: await api.loginAs(`res${i}@example.com`) });
  }
  host = { id: data.user._id, client: await api.loginAs(data.user.email) };
});
after(() => api?.stop());

let count = 0;
async function newDeparture({ capacity = 6, price = 50 } = {}) {
  count++;
  const start = 10 * DAY + count * 60 * 60 * 1000;
  const response = await api.post("/departures", {
    experienceId: data.experience._id,
    startAt: fromNow(start),
    endAt: fromNow(start + 2 * 60 * 60 * 1000),
    capacity,
    price,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

const seatsOf = async (id) => {
  const { seatsBooked, seatsHeld } = await Departure.findById(id).setOptions({ withDeleted: true }).lean();
  return { seatsBooked, seatsHeld };
};

async function fill(rider, lines) {
  let cart;
  for (const [departure, quantity] of lines) {
    const response = await rider.client.post("/cart/items", { departureId: departure._id, quantity });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    cart = response.body.data;
  }
  return cart.total;
}

const newOrderId = () => new mongoose.Types.ObjectId().toString();
const inMinutes = (minutes) => new Date(Date.now() + minutes * 60 * 1000).toISOString();
const reserve = (rider, expectedTotal, orderId = newOrderId(), expiresAt = inMinutes(15)) =>
  api.internal("POST", "/reservations", { orderId, userId: rider.id, expectedTotal, expiresAt });
const confirm = (orderId, body = {}) => api.internal("POST", `/reservations/${orderId}/confirm`, body);
const release = (orderId, body) => api.internal("POST", `/reservations/${orderId}/release`, body);

describe("internalAuth y configuración", () => {
  test("sin X-Internal-Token, o con otro, 401; nada de esto cuelga de /api", async () => {
    const body = { orderId: newOrderId(), userId: riders[0].id, expectedTotal: 0, expiresAt: inMinutes(15) };
    const responses = await Promise.all([
      api.internal("POST", "/reservations", body, {}),
      api.internal("POST", "/reservations", body, { "x-internal-token": "otro" }),
      api.internal("POST", "/reservations", body, { "x-internal-token": `${process.env.INTERNAL_API_TOKEN}x` }),
      api.internal("POST", `/reservations/${newOrderId()}/confirm`, {}, { authorization: `Bearer ${api.token}` }),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401]);
    assert.equal((await fetch(`${api.base}/internal/reservations`, { method: "POST" })).status, 404);
  });

  test("el X-Request-Id viaja y nada se guarda en cachés", async () => {
    const response = await api.internal("POST", `/reservations/${newOrderId()}/confirm`, {}, {
      "x-internal-token": process.env.INTERNAL_API_TOKEN,
      "x-request-id": "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b",
    });
    assert.equal(response.status, 404);
    assert.equal(response.headers.get("cache-control"), "no-store");
  });

  test("INTERNAL_API_TOKEN corto o RESERVATION_GRACE_MINUTES raro no arrancan", () => {
    assert.deepEqual({ ...internalConfigFrom({}) }, { token: null, graceMinutes: 5 });
    assert.throws(() => internalConfigFrom({ INTERNAL_API_TOKEN: "corto" }), /at least 32/);
    assert.throws(() => internalConfigFrom({ RESERVATION_GRACE_MINUTES: "0" }), /RESERVATION_GRACE_MINUTES/);
    assert.throws(() => internalConfigFrom({ RESERVATION_GRACE_MINUTES: "dos" }), /RESERVATION_GRACE_MINUTES/);
    assert.equal(internalConfigFrom({ RESERVATION_GRACE_MINUTES: "10" }).graceMinutes, 10);
  });

  test("el body es estricto: campos de más, ids raros o expiresAt pasado son 400", async () => {
    const base = { orderId: newOrderId(), userId: riders[0].id, expectedTotal: 10, expiresAt: inMinutes(15) };
    const responses = await Promise.all([
      api.internal("POST", "/reservations", { ...base, total: 10 }),
      api.internal("POST", "/reservations", { ...base, orderId: "nope" }),
      api.internal("POST", "/reservations", { ...base, expiresAt: "mañana" }),
      api.internal("POST", "/reservations", { ...base, expiresAt: inMinutes(-1) }),
      api.internal("POST", "/reservations", { ...base, expiresAt: inMinutes(24 * 60) }),
      release(newOrderId(), { reason: "refund", lines: [{ departureId: newOrderId(), seats: 1 }] }),
      release(newOrderId(), { reason: "olvido" }),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [400, 400, 400, 400, 400, 400, 400]);
  });
});

describe("POST /internal/reservations", () => {
  test("aparta las plazas, guarda la foto y vacía el carrito; repetida, 200 con lo mismo", async () => {
    const [a, b] = [await newDeparture({ price: 89 }), await newDeparture({ price: 45.5 })];
    const total = await fill(riders[0], [[a, 2], [b, 1]]);
    const orderId = newOrderId();
    const expiresAt = inMinutes(15);

    const created = await reserve(riders[0], total, orderId, expiresAt);
    assert.equal(created.status, 201, JSON.stringify(created.body));
    const reservation = created.body.data;
    assert.deepEqual(
      [reservation.orderId, reservation.userId, reservation.state, reservation.totalCents, reservation.totalItems, reservation.expiresAt],
      [orderId, riders[0].id, "held", 22350, 3, expiresAt]
    );
    assert.deepEqual(
      reservation.lines.map((line) => [line.departureId, line.seats, line.unitPriceCents, line.subtotalCents, line.departureSku, line.hostUserId]),
      [
        [a._id, 2, 8900, 17800, a.sku, data.user._id],
        [b._id, 1, 4550, 4550, b.sku, data.user._id],
      ]
    );
    assert.ok(reservation.lines.every((line) => line.experienceTitle === "Pirineo en moto" && line.requiresDocument === true));
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 2 });
    assert.deepEqual(await seatsOf(b._id), { seatsBooked: 0, seatsHeld: 1 });
    const cart = (await riders[0].client.get("/cart")).body.data;
    assert.deepEqual([cart.items.length, cart.total], [0, 0]);

    // Pagos no recibió la respuesta y repite: lo mismo, sin apartar otra vez
    const again = await reserve(riders[0], total, orderId, expiresAt);
    assert.equal(again.status, 200);
    assert.deepEqual(again.body.data, reservation);
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 2 });
    // Aunque el carrito ya esté vacío y el total sea otro: manda el orderId
    assert.equal((await reserve(riders[0], 0, orderId, expiresAt)).status, 200);
    assert.equal(await SeatReservation.countDocuments({ orderId }), 1);

    // El mismo orderId con otro usuario: no es suyo
    const other = await reserve(riders[1], 0, orderId);
    assert.deepEqual([other.status, other.body.code], [409, "ORDER_ID_TAKEN"]);
  });

  test("la misma llamada diez veces a la vez: una reserva y las plazas una sola vez", async () => {
    const departure = await newDeparture();
    const total = await fill(riders[2], [[departure, 2]]);
    const orderId = newOrderId();
    const expiresAt = inMinutes(15);
    const responses = await Promise.all(Array.from({ length: 10 }, () => reserve(riders[2], total, orderId, expiresAt)));
    assert.deepEqual(responses.map((response) => response.status).sort(), [200, 200, 200, 200, 200, 200, 200, 200, 200, 201]);
    assert.ok(responses.every((response) => response.body.data.orderId === orderId));
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 2 });
  });

  test("CART_EMPTY, USER_NOT_FOUND, CART_TOTAL_CHANGED, CART_NOT_READY", async () => {
    assert.deepEqual(
      [(await reserve(riders[3], 0)).status, (await reserve(riders[3], 0)).body.code],
      [409, "CART_EMPTY"]
    );
    const ghost = await reserve({ id: newOrderId() }, 0);
    assert.deepEqual([ghost.status, ghost.body.code], [404, "USER_NOT_FOUND"]);

    const departure = await newDeparture({ capacity: 2, price: 60 });
    const total = await fill(riders[3], [[departure, 2]]);
    const changed = await reserve(riders[3], total + 1);
    assert.deepEqual([changed.status, changed.body.code, changed.body.details[0].field], [409, "CART_TOTAL_CHANGED", "expectedTotal"]);

    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 1 });
    const notReady = await reserve(riders[3], total);
    assert.deepEqual([notReady.status, notReady.body.code], [409, "CART_NOT_READY"]);
    assert.match(notReady.body.details[0].field, /^items\./);
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 0 });
    // Nada ha cambiado: ni plazas apartadas ni reserva
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
  });

  test("OWN_EXPERIENCE y BOOKING_ALREADY_EXISTS (también con los pedidos viejos de la API)", async () => {
    const departure = await newDeparture();
    const own = await reserve(host, await fill(host, [[departure, 1]]));
    assert.deepEqual([own.status, own.body.code], [403, "OWN_EXPERIENCE"]);

    assert.equal((await reserve(riders[4], await fill(riders[4], [[departure, 1]]))).status, 201);
    const twice = await reserve(riders[4], await fill(riders[4], [[departure, 1]]));
    assert.deepEqual([twice.status, twice.body.code], [409, "BOOKING_ALREADY_EXISTS"]);
    // Y al revés: el flujo viejo (/api/orders) ve las plazas de pagos
    const viaOrders = await riders[4].client.post("/orders", { expectedTotal: 50 });
    assert.deepEqual([viaOrders.status, viaOrders.body.code], [409, "BOOKING_ALREADY_EXISTS"]);

    const other = await newDeparture();
    assert.equal((await riders[5].client.post("/orders", { expectedTotal: await fill(riders[5], [[other, 1]]) })).status, 201);
    const afterOrder = await reserve(riders[5], await fill(riders[5], [[other, 1]]));
    assert.deepEqual([afterOrder.status, afterOrder.body.code], [409, "BOOKING_ALREADY_EXISTS"]);
  });

  test("veinte reservas a la vez por las dos últimas plazas: entran dos", async () => {
    const departure = await newDeparture({ capacity: 3 });
    assert.equal((await reserve(riders[19], await fill(riders[19], [[departure, 1]]))).status, 201);

    const totals = [];
    for (const racer of racers) totals.push(await fill(racer, [[departure, 1]]));
    const responses = await Promise.all(racers.map((rider, i) => reserve(rider, totals[i])));
    const statuses = responses.map((response) => response.status);
    assert.equal(statuses.filter((status) => status === 201).length, 2, statuses.join());
    assert.equal(statuses.filter((status) => status === 409).length, 18, statuses.join());
    const codes = responses.filter((response) => response.status === 409).map((response) => response.body.code);
    assert.ok(codes.every((code) => code === "NOT_ENOUGH_SEATS" || code === "CART_NOT_READY"), codes.join());
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 3 });
    assert.equal(await SeatReservation.countDocuments({ "lines.departureId": departure._id }), 3);
  });
});

describe("confirm y release", () => {
  async function held(rider, lines) {
    const response = await reserve(rider, await fill(rider, lines));
    assert.equal(response.status, 201, JSON.stringify(response.body));
    return response.body.data;
  }

  test("confirm: held pasa a pagada; repetido, 200 igual; sin reserva, 404", async () => {
    const departure = await newDeparture();
    const { orderId } = await held(riders[7], [[departure, 2]]);

    const confirmed = await confirm(orderId);
    assert.equal(confirmed.status, 200);
    assert.equal(confirmed.body.data.state, "confirmed");
    assert.ok(confirmed.body.data.confirmedAt);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });

    const again = await confirm(orderId);
    assert.deepEqual([again.status, again.body.data], [200, confirmed.body.data]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });

    const missing = await confirm(newOrderId());
    assert.deepEqual([missing.status, missing.body.code], [404, "RESERVATION_NOT_FOUND"]);
  });

  test("release sin lines: las apartadas vuelven; repetido no hace nada; confirm después, RESERVATION_RELEASED", async () => {
    const departure = await newDeparture();
    const { orderId } = await held(riders[8], [[departure, 3]]);

    const released = await release(orderId, { reason: "cancelled" });
    assert.equal(released.status, 200);
    assert.deepEqual([released.body.data.state, released.body.data.releaseReason], ["released", "cancelled"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });

    const again = await release(orderId, { reason: "compensation" });
    assert.deepEqual([again.status, again.body.data], [200, released.body.data]);

    const late = await confirm(orderId);
    assert.deepEqual([late.status, late.body.code], [409, "RESERVATION_RELEASED"]);
    assert.deepEqual([(await release(newOrderId(), { reason: "expired" })).status], [404]);
  });

  test("confirm con late: bookLate si caben; si no, SEATS_GONE", async () => {
    const departure = await newDeparture({ capacity: 2 });
    const { orderId } = await held(riders[9], [[departure, 2]]);
    await release(orderId, { reason: "expired" });

    const late = await confirm(orderId, { late: true });
    assert.deepEqual([late.status, late.body.data.state], [200, "confirmed"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });

    const full = await newDeparture({ capacity: 2 });
    const gone = await held(riders[10], [[full, 2]]);
    await release(gone.orderId, { reason: "expired" });
    await held(riders[11], [[full, 1]]);
    const tooLate = await confirm(gone.orderId, { late: true });
    assert.deepEqual([tooLate.status, tooLate.body.code], [409, "SEATS_GONE"]);
    assert.deepEqual(await seatsOf(full._id), { seatsBooked: 0, seatsHeld: 1 });
  });

  test("release con lines: solo las pagadas, una vez por releaseId, y al final todas", async () => {
    const [a, b] = [await newDeparture(), await newDeparture()];
    const { orderId } = await held(riders[12], [[a, 2], [b, 1]]);

    const early = await release(orderId, { reason: "refund", releaseId: "re_1", lines: [{ departureId: a._id, seats: 1 }] });
    assert.deepEqual([early.status, early.body.code], [409, "RESERVATION_NOT_CONFIRMED"]);
    await confirm(orderId);

    const partial = await release(orderId, { reason: "refund", releaseId: "re_1", lines: [{ departureId: a._id, seats: 1 }] });
    assert.equal(partial.status, 200);
    assert.equal(partial.body.data.state, "partially_released");
    assert.deepEqual(partial.body.data.lines.map((line) => line.releasedSeats), [1, 0]);
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 1, seatsHeld: 0 });

    // El mismo reembolso otra vez: nada
    const again = await release(orderId, { reason: "refund", releaseId: "re_1", lines: [{ departureId: a._id, seats: 1 }] });
    assert.deepEqual(again.body.data, partial.body.data);
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 1, seatsHeld: 0 });

    const tooMany = await release(orderId, { reason: "refund", releaseId: "re_2", lines: [{ departureId: a._id, seats: 2 }] });
    assert.deepEqual([tooMany.status, tooMany.body.code], [409, "RELEASE_EXCEEDS_SEATS"]);
    const elsewhere = await release(orderId, { reason: "refund", releaseId: "re_3", lines: [{ departureId: newOrderId(), seats: 1 }] });
    assert.equal(elsewhere.body.code, "RELEASE_EXCEEDS_SEATS");

    // Un partially_released sigue confirmado: confirm repetido no hace nada
    assert.equal((await confirm(orderId)).body.data.state, "partially_released");

    // El resto, sin lines: vuelven solo las que quedaban
    const rest = await release(orderId, { reason: "refund" });
    assert.deepEqual([rest.body.data.state, rest.body.data.lines.map((line) => line.releasedSeats)], ["released", [2, 1]]);
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 0 });
    assert.deepEqual(await seatsOf(b._id), { seatsBooked: 0, seatsHeld: 0 });
  });

  test("con plazas de pagos, la salida no se elimina ni se desactiva (DEPARTURE_HAS_BOOKINGS)", async () => {
    const departure = await newDeparture();
    const { orderId } = await held(riders[13], [[departure, 1]]);
    const removed = await api.patch(`/departures/${departure._id}/delete`);
    assert.deepEqual([removed.status, removed.body.code], [409, "DEPARTURE_HAS_BOOKINGS"]);
    await confirm(orderId);
    const deactivated = await api.patch(`/departures/${departure._id}/active`, { isActive: false });
    assert.deepEqual([deactivated.status, deactivated.body.code], [409, "DEPARTURE_HAS_BOOKINGS"]);
    await release(orderId, { reason: "refund" });
    assert.equal((await api.patch(`/departures/${departure._id}/delete`)).status, 204);
  });
});

describe("la red de seguridad y check:integrity", () => {
  test("releaseStale suelta las held pasado expiresAt + el margen, y solo esas", async () => {
    const [a, b] = [await newDeparture(), await newDeparture()];
    const stale = await reserve(riders[14], await fill(riders[14], [[a, 2]]), newOrderId(), inMinutes(1));
    const paid = await reserve(riders[15], await fill(riders[15], [[b, 1]]), newOrderId(), inMinutes(1));
    const fresh = await reserve(riders[16], await fill(riders[16], [[b, 1]]), newOrderId(), inMinutes(30));
    await confirm(paid.body.data.orderId);

    // Dentro del margen (expiresAt + 5 min): todavía nada
    assert.deepEqual(await reservationService.releaseStale(new Date(Date.now() + 4 * 60 * 1000)), { released: 0 });
    assert.deepEqual(await reservationService.releaseStale(new Date(Date.now() + 10 * 60 * 1000)), { released: 1 });

    const states = await SeatReservation.find({ orderId: { $in: [stale, paid, fresh].map((r) => r.body.data.orderId) } }).lean();
    const byOrder = new Map(states.map((reservation) => [String(reservation.orderId), reservation]));
    assert.deepEqual(
      [stale, paid, fresh].map((r) => byOrder.get(r.body.data.orderId).state),
      ["released", "confirmed", "held"]
    );
    assert.equal(byOrder.get(stale.body.data.orderId).releaseReason, "expired");
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 0 });
    assert.deepEqual(await seatsOf(b._id), { seatsBooked: 1, seatsHeld: 1 });
    // Otra pasada: nada más
    assert.deepEqual(await reservationService.releaseStale(new Date(Date.now() + 10 * 60 * 1000)), { released: 0 });
  });

  test("check:integrity cuenta las plazas de pagos: sin problemas, y si se tocan a mano, las recalcula", async () => {
    const seatProblems = async () => (await checkIntegrity()).filter((problem) => problem.collection === "departures");
    assert.deepEqual(await seatProblems(), []);

    const departure = await newDeparture();
    const { body } = await reserve(riders[17], await fill(riders[17], [[departure, 2]]));
    await reserve(riders[18], await fill(riders[18], [[departure, 1]]));
    await confirm(body.data.orderId);
    await release(body.data.orderId, { reason: "refund", releaseId: "re_x", lines: [{ departureId: departure._id, seats: 1 }] });
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 1, seatsHeld: 1 });
    assert.deepEqual(await seatProblems(), []);

    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 4, seatsHeld: 0 });
    const problems = await seatProblems();
    assert.equal(problems.length, 1);
    assert.match(problems[0].detail, /give 1 and 1/);
  });
});
