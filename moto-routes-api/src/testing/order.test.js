import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { Booking } from "../models/booking.model.js";
import { CartItem } from "../models/cartItem.model.js";
import { Departure } from "../models/departure.model.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { bookingRepository } from "../repositories/booking.repository.js";
import { checkIntegrity } from "../services/integrity.service.js";
import { orderService } from "../services/order.service.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";

// Pagos, fase 2: del carrito al pedido. Las plazas se apartan con el pedido y vuelven si caduca o se cancela
let api;
let data;
let riders;
let host;
before(async () => {
  api = await startApi("order");
  data = await seedBasics(api);
  riders = [];
  for (let i = 1; i <= 6; i++) {
    await api.post("/users", { name: `Rider ${i}`, email: `order${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id });
    riders.push(await api.loginAs(`order${i}@example.com`));
  }
  // El anfitrión de la experiencia de seedBasics
  host = await api.loginAs(data.user.email);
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

// Añade al carrito y devuelve el total que ve el rider
async function fill(rider, lines) {
  let cart;
  for (const [departure, quantity] of lines) {
    const response = await rider.post("/cart/items", { departureId: departure._id, quantity });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    cart = response.body.data;
  }
  return cart.total;
}

const order = (rider, expectedTotal, headers) => rider.post("/orders", { expectedTotal }, headers);

describe("quién puede", () => {
  test("sin sesión, 401; el admin no compra (403)", async () => {
    const id = "6710a1b2c3d4e5f6a7b8c997";
    const responses = await Promise.all([
      api.anonymous.post("/orders", { expectedTotal: 0 }),
      api.anonymous.get("/orders/mine"),
      api.anonymous.get(`/orders/${id}`),
      api.anonymous.patch(`/orders/${id}/cancel`),
      api.anonymous.get("/bookings"),
      api.anonymous.get("/profile/me/bookings"),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401, 401, 401]);
    assert.equal((await api.post("/orders", { expectedTotal: 0 })).status, 403);
  });

  test("expectedTotal es obligatorio y el body no admite nada más", async () => {
    assert.equal((await riders[0].post("/orders", {})).status, 400);
    assert.equal((await riders[0].post("/orders", { expectedTotal: 10, total: 1 })).status, 400);
  });
});

describe("crear el pedido", () => {
  test("con dos salidas: pedido, líneas, pago, reservas, plazas apartadas y carrito vacío", async () => {
    const [a, b] = [await newDeparture({ price: 89 }), await newDeparture({ price: 45.5 })];
    const total = await fill(riders[0], [[a, 2], [b, 1]]);
    assert.equal(total, 223.5);

    const before = Date.now();
    const response = await order(riders[0], total);
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const created = response.body.data;
    assert.match(created.code, /^RTL-ORD-\d{6}-[0-9A-Z]{5}$/);
    assert.deepEqual([created.state, created.total, created.totalCents, created.totalItems, created.currency], ["pending", 223.5, 22350, 3, "EUR"]);
    const holdMs = new Date(created.expiresAt).getTime() - before;
    assert.ok(holdMs > 14 * 60 * 1000 && holdMs <= 15 * 60 * 1000 + 5000, `${holdMs} ms`);
    assert.deepEqual(created.items.map((item) => [item.seats, item.unitPrice, item.subtotal, item.departureSku]), [
      [2, 89, 178, a.sku],
      [1, 45.5, 45.5, b.sku],
    ]);
    assert.deepEqual([created.payment.state, created.payment.amountCents], ["pending", 22350]);
    assert.deepEqual(created.bookings.map((booking) => [booking.state, booking.seats]).sort(), [["pending_payment", 1], ["pending_payment", 2]]);
    assert.ok(created.bookings.every((booking) => /^RTL-BKG-/.test(booking.code)));

    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 2 });
    assert.deepEqual(await seatsOf(b._id), { seatsBooked: 0, seatsHeld: 1 });
    const cart = (await riders[0].get("/cart")).body.data;
    assert.deepEqual([cart.items.length, cart.totalItems, cart.total], [0, 0, 0]);

    // La tienda ya descuenta las apartadas
    const shop = (await api.anonymous.get(`/shop/experiences/${data.experience.slug}/departures`)).body.data;
    assert.equal(shop.find((departure) => departure._id === a._id).seatsLeft, 4);

    // Lo lee su dueño; otro rider no lo ve (404) y el admin sí
    assert.equal((await riders[0].get(`/orders/${created._id}`)).body.data.code, created.code);
    assert.equal((await riders[1].get(`/orders/${created._id}`)).body.code, "ORDER_NOT_FOUND");
    assert.equal((await api.get(`/orders/${created._id}`)).status, 200);
    assert.deepEqual((await riders[0].get("/orders/mine")).body.data.map((mine) => mine._id), [created._id]);
  });

  test("CART_EMPTY sin carrito o con el carrito vacío", async () => {
    assert.equal((await order(riders[5], 0)).body.code, "CART_EMPTY");
    const departure = await newDeparture();
    await fill(riders[5], [[departure, 1]]);
    await riders[5].delete("/cart");
    assert.equal((await order(riders[5], 0)).body.code, "CART_EMPTY");
  });

  test("CART_NOT_READY si alguna línea no se puede comprar, CART_TOTAL_CHANGED si el precio cambió", async () => {
    const [a, b] = [await newDeparture({ capacity: 4 }), await newDeparture({ price: 30 })];
    const total = await fill(riders[1], [[a, 3], [b, 1]]);
    await Departure.updateOne({ _id: a._id }, { seatsBooked: 2 });
    const notReady = await order(riders[1], total);
    assert.equal(notReady.status, 409);
    assert.equal(notReady.body.code, "CART_NOT_READY");
    assert.equal(notReady.body.details.length, 1);
    assert.equal(notReady.body.details[0].message, "not_enough_seats");
    await Departure.updateOne({ _id: a._id }, { seatsBooked: 0 });

    await api.patch(`/departures/${b._id}`, { price: 35 });
    const changed = await order(riders[1], total);
    assert.equal(changed.body.code, "CART_TOTAL_CHANGED");
    assert.deepEqual(changed.body.details, [{ field: "expectedTotal", message: "the cart total is now 185" }]);
    // No se ha creado nada y el carrito sigue lleno
    assert.equal(await Order.countDocuments({ userId: (await riders[1].get("/profile/me")).body._id }), 0);
    assert.deepEqual(await seatsOf(a._id), { seatsBooked: 0, seatsHeld: 0 });
    assert.equal((await order(riders[1], 185)).status, 201);
  });

  test("un anfitrión no reserva en sus experiencias (OWN_EXPERIENCE)", async () => {
    const departure = await newDeparture();
    const total = await fill(host, [[departure, 1]]);
    const response = await order(host, total);
    assert.deepEqual([response.status, response.body.code], [403, "OWN_EXPERIENCE"]);
  });

  test("una reserva activa por salida (BOOKING_ALREADY_EXISTS)", async () => {
    const departure = await newDeparture();
    assert.equal((await order(riders[2], await fill(riders[2], [[departure, 1]]))).status, 201);
    const again = await order(riders[2], await fill(riders[2], [[departure, 1]]));
    assert.deepEqual([again.status, again.body.code], [409, "BOOKING_ALREADY_EXISTS"]);
    await riders[2].delete("/cart");
  });
});

describe("peticiones a la vez", () => {
  test("cinco riders a por dos plazas: dos pedidos y tres sin plazas", async () => {
    const departure = await newDeparture({ capacity: 2 });
    const players = riders.slice(1, 6);
    const totals = [];
    for (const rider of players) totals.push(await fill(rider, [[departure, 1]]));
    const responses = await Promise.all(players.map((rider, i) => order(rider, totals[i])));
    const statuses = responses.map((response) => response.status).sort();
    assert.deepEqual(statuses, [201, 201, 409, 409, 409]);
    // Sin plazas: NOT_ENOUGH_SEATS si choca al apartarlas, o CART_NOT_READY si al recalcular su
    // carrito ya ve las plazas que ha apartado otro
    const codes = responses.filter((response) => response.status === 409).map((response) => response.body.code);
    assert.ok(codes.every((code) => code === "NOT_ENOUGH_SEATS" || code === "CART_NOT_READY"), codes.join());
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 2 });
    for (const rider of players) await rider.delete("/cart");
  });

  test("si falla a mitad (al crear las reservas), no queda nada", async () => {
    const departure = await newDeparture({ capacity: 3 });
    const total = await fill(riders[3], [[departure, 2]]);
    const original = bookingRepository.createMany;
    bookingRepository.createMany = async () => {
      throw new Error("falla al crear las reservas");
    };
    try {
      assert.equal((await order(riders[3], total)).status, 500);
    } finally {
      bookingRepository.createMany = original;
    }
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
    assert.equal(await Payment.countDocuments({ amountCents: 10000 }), 0);
    assert.equal((await riders[3].get("/cart")).body.data.items.length, 1);
    await riders[3].delete("/cart");
  });

  test("con Idempotency-Key, la misma petición crea un solo pedido", async () => {
    const departure = await newDeparture();
    const total = await fill(riders[4], [[departure, 2]]);
    const key = { "Idempotency-Key": randomUUID() };
    const first = await order(riders[4], total, key);
    const second = await order(riders[4], total, key);
    assert.equal(first.status, 201, JSON.stringify(first.body));
    assert.equal(second.status, 201);
    assert.equal(second.headers.get("idempotent-replayed"), "true");
    assert.deepEqual(second.body, first.body);
    assert.equal(await Booking.countDocuments({ departureId: departure._id }), 1);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 2 });
  });
});

describe("caducar y cancelar", () => {
  test("pasados 15 minutos caduca: plazas de vuelta, reservas expired, pago cancelled", async () => {
    const departure = await newDeparture();
    const created = (await order(riders[5], await fill(riders[5], [[departure, 3]]))).body.data;
    assert.deepEqual(await orderService.expirePending(new Date()), { expired: 0 });

    const later = new Date(Date.now() + 16 * 60 * 1000);
    assert.ok((await orderService.expirePending(later)).expired >= 1);
    const expired = (await riders[5].get(`/orders/${created._id}`)).body.data;
    assert.equal(expired.state, "expired");
    assert.ok(expired.expiredAt);
    assert.equal(expired.payment.state, "cancelled");
    assert.deepEqual(expired.bookings.map((booking) => booking.state), ["expired"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
  });

  test("POST /orders/expire (admin) hace lo mismo y no toca un pedido ya pagado", async () => {
    const [a, b] = [await newDeparture(), await newDeparture()];
    const pending = (await order(riders[0], await fill(riders[0], [[a, 1]]))).body.data;
    const paid = (await order(riders[1], await fill(riders[1], [[b, 1]]))).body.data;
    // Como si ya se hubiera pagado (fase 3) y los dos hubieran pasado su hora
    await Order.updateOne({ _id: paid._id }, { state: "paid" });
    await Order.updateMany({ _id: { $in: [pending._id, paid._id] } }, { expiresAt: new Date(Date.now() - 1000) });

    assert.equal((await riders[0].post("/orders/expire")).status, 403);
    const response = await api.post("/orders/expire");
    assert.equal(response.status, 200);
    assert.ok(response.body.data.expired >= 1);
    assert.equal((await Order.findById(pending._id).lean()).state, "expired");
    assert.equal((await Order.findById(paid._id).lean()).state, "paid");
    assert.deepEqual(await seatsOf(b._id), { seatsBooked: 0, seatsHeld: 1 });
    // Lo dejamos como estaba para check:integrity
    await Order.updateOne({ _id: paid._id }, { state: "pending", expiresAt: new Date(Date.now() + 60 * 60 * 1000) });
  });

  test("el rider cancela su pedido sin pagar; otro no puede y dos veces es un 409", async () => {
    const departure = await newDeparture();
    const created = (await order(riders[2], await fill(riders[2], [[departure, 2]]))).body.data;
    assert.equal((await riders[3].patch(`/orders/${created._id}/cancel`)).body.code, "ORDER_NOT_FOUND");
    const cancelled = await riders[2].patch(`/orders/${created._id}/cancel`);
    assert.equal(cancelled.status, 200);
    assert.equal(cancelled.body.data.state, "cancelled");
    assert.deepEqual(cancelled.body.data.bookings.map((booking) => booking.state), ["cancelled"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
    assert.equal((await riders[2].patch(`/orders/${created._id}/cancel`)).body.code, "ORDER_NOT_PENDING");

    // Una cancelada no cuenta: puede volver a pedir esa salida
    assert.equal((await order(riders[2], await fill(riders[2], [[departure, 1]]))).status, 201);
  });

  test("cancelar y caducar a la vez: solo uno cierra el pedido", async () => {
    const departure = await newDeparture();
    const created = (await order(riders[4], await fill(riders[4], [[departure, 2]]))).body.data;
    await Order.updateOne({ _id: created._id }, { expiresAt: new Date(Date.now() - 1000) });
    const [cancel] = await Promise.all([riders[4].patch(`/orders/${created._id}/cancel`), orderService.expirePending()]);
    const state = (await Order.findById(created._id).lean()).state;
    assert.ok(state === "cancelled" ? cancel.status === 200 : cancel.body.code === "ORDER_NOT_PENDING");
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
  });
});

describe("leer reservas y salidas con reservas", () => {
  test("mis reservas, el listado del admin y el del anfitrión", async () => {
    const mine = (await riders[0].get("/profile/me/bookings")).body.data;
    assert.ok(mine.length >= 1);
    assert.ok(mine.every((booking) => booking.experience.title && booking.departure.sku));
    const starts = mine.map((booking) => new Date(booking.departure.startAt).getTime());
    assert.deepEqual(starts, [...starts].sort((a, b) => a - b));

    const all = await api.get("/bookings?limit=5&page=1&state=pending_payment");
    assert.equal(all.status, 200);
    assert.ok(Number(all.headers.get("x-total-count")) >= 1);
    assert.ok(all.body.every((booking) => booking.state === "pending_payment" && booking.user.email));

    // El anfitrión ve las de su experiencia (todas las de estos tests); un rider, 403
    assert.equal((await host.get("/bookings")).body.length, await Booking.countDocuments({ experienceId: data.experience._id }));
    assert.equal((await riders[0].get("/bookings")).status, 403);
    assert.equal((await api.get("/bookings?q=x")).status, 400);
  });

  test("una salida con reservas activas no se elimina ni se desactiva", async () => {
    const departure = await newDeparture();
    const created = (await order(riders[3], await fill(riders[3], [[departure, 1]]))).body.data;
    const removed = await api.patch(`/departures/${departure._id}/delete`);
    assert.deepEqual([removed.status, removed.body.code], [409, "DEPARTURE_HAS_BOOKINGS"]);
    const deactivated = await api.patch(`/departures/${departure._id}/active`, { isActive: false });
    assert.deepEqual([deactivated.status, deactivated.body.code], [409, "DEPARTURE_HAS_BOOKINGS"]);
    await riders[3].patch(`/orders/${created._id}/cancel`);
    assert.equal((await api.patch(`/departures/${departure._id}/delete`)).status, 204);
  });

  test("después de todo, check:integrity no encuentra nada", async () => {
    await CartItem.deleteMany({});
    assert.deepEqual(await checkIntegrity(), []);
  });
});
