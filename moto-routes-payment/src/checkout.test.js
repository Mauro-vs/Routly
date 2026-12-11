import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { after, before, describe, it } from "node:test";
import { CheckoutRequest } from "./models/checkoutRequest.model.js";
import { Order } from "./models/order.model.js";
import { OrderItem } from "./models/orderItem.model.js";
import { Payment } from "./models/payment.model.js";
import { Ticket } from "./models/ticket.model.js";
import { CONTRACT_TOTAL_CENTS } from "./testing/fakeStockClient.js";
import { startDbApp } from "./testing/db.js";
import { holdersFor } from "./testing/holders.js";

/*
 * La saga del checkout (fase 3), con MongoDB de verdad y la API falsa (testing/fakeStockClient.js,
 * hecha con los ejemplos de contracts/internal-reservations.json). Lo que no puede pasar nunca: dos
 * pedidos por una compra, plazas apartadas sin pedido que las suelte, o un pedido a medias.
 */
const contract = JSON.parse(readFileSync(new URL("../../contracts/internal-reservations.json", import.meta.url), "utf8"));
const reserveExample = (name) => contract.endpoints.reserve.examples.find((example) => example.name === name).response;

const TOTAL = CONTRACT_TOTAL_CENTS / 100;
let t;
before(async () => {
  t = await startDbApp("checkout");
});
after(() => t?.stop());

// Los mismos titulares para la misma clave (un reintento manda el mismo body)
const holdersByKey = new Map();
const holdersOf = (key) => {
  if (!holdersByKey.has(key)) holdersByKey.set(key, holdersFor());
  return holdersByKey.get(key);
};
const checkout = (user, { expectedTotal = TOTAL, key = randomUUID(), headers = {}, holders = holdersOf(key) } = {}) =>
  user.post("/payments/checkout", { expectedTotal, holders }, { "idempotency-key": key, ...headers });
const reservesOf = (orderId) => t.stock.calls.filter((call) => call.op === "reserve" && call.orderId === String(orderId));

describe("quién compra", () => {
  it("sin sesión 401; el admin no compra (403); sin Idempotency-Key o sin UUID v4, 400; el body es estricto", async () => {
    const anonymous = await t.app.request("/payments/checkout", { method: "POST" });
    assert.equal(anonymous.status, 401);
    const admin = await t.user({ role: "admin" });
    assert.equal((await checkout(admin)).status, 403);

    const rider = await t.user();
    const noKey = await rider.post("/payments/checkout", { expectedTotal: TOTAL, holders: holdersFor() });
    assert.deepEqual([noKey.status, noKey.body.details[0].field], [400, "Idempotency-Key"]);
    assert.equal((await checkout(rider, { key: "otra-cosa" })).status, 400);
    const extra = await rider.post("/payments/checkout", { expectedTotal: TOTAL, holders: [] }, { "idempotency-key": randomUUID() });
    assert.equal(extra.status, 400);
    // Un titular por plaza, siempre: sin holders no hay pedido
    const noHolders = await rider.post("/payments/checkout", { expectedTotal: TOTAL }, { "idempotency-key": randomUUID() });
    assert.deepEqual([noHolders.status, noHolders.body.details?.[0]?.field], [400, "holders"]);
    assert.equal(t.stock.calls.length, 0);
  });
});

describe("la saga", () => {
  it("feliz: reserva en la API y, en una transacción, pedido, líneas, pago y una entrada por plaza", async () => {
    const rider = await t.user({ role: "host", name: "Lucía Gil" });
    t.stock.fillCart(rider.id);
    const requestId = randomUUID();
    const before = Date.now();
    const response = await checkout(rider, { headers: { "x-request-id": requestId } });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const order = response.body.data;

    assert.match(order.code, /^RTL-ORD-\d{6}-[0-9A-Z]{5}$/);
    assert.deepEqual(
      [order.state, order.stockState, order.totalCents, order.total, order.totalItems, order.currency],
      ["pending", "held", 22350, 223.5, 3, "EUR"]
    );
    assert.deepEqual(order.buyer, { name: "Lucía Gil", email: rider.email });
    const holdMs = new Date(order.expiresAt).getTime() - before;
    assert.ok(holdMs > 14 * 60 * 1000 && holdMs <= 15 * 60 * 1000 + 5000, `${holdMs} ms`);
    assert.deepEqual(order.items.map((item) => [item.seats, item.unitPriceCents, item.subtotalCents]), [[2, 8900, 17800], [1, 4550, 4550]]);
    assert.deepEqual([order.payment.state, order.payment.amountCents], ["pending", 22350]);
    assert.equal(order.tickets.length, 3);
    assert.ok(order.tickets.every((ticket) => ticket.state === "pending_payment" && /^RTL-TKT-/.test(ticket.code)));
    // Cada entrada con su titular, del documento solo el tipo y los 4 últimos
    assert.ok(order.tickets.every((ticket) => ticket.holder.documentType === "dni" && /^[0-9A-Z]{4}$/.test(ticket.holder.documentLast4)));
    assert.ok(order.tickets.every((ticket) => !("documentHash" in ticket.holder) && !("documentNumber" in ticket.holder)));

    // La API recibió el orderId del pedido, el usuario, el total, el plazo y el X-Request-Id
    const [call] = reservesOf(order._id);
    assert.deepEqual([call.body.userId, call.body.expectedTotal, call.body.expiresAt, call.requestId], [rider.id, TOTAL, order.expiresAt, requestId]);
    assert.equal((await CheckoutRequest.findOne({ orderId: order._id }).lean()).state, "completed");
    assert.deepEqual(
      await Promise.all([OrderItem, Payment, Ticket].map((model) => model.countDocuments({ orderId: order._id }))),
      [2, 1, 3]
    );

    // Su dueño lo lee igual
    const read = await rider.get(`/payments/orders/${order._id}`);
    assert.deepEqual(read.body.data, order);
  });

  it("la misma clave otra vez: el mismo pedido (Idempotent-Replayed), sin volver a la API; con otro body, 422", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const key = randomUUID();
    const first = await checkout(rider, { key });
    const again = await checkout(rider, { key });
    assert.equal(again.status, 201);
    assert.equal(again.headers.get("idempotent-replayed"), "true");
    assert.deepEqual(again.body.data, first.body.data);
    assert.equal(reservesOf(first.body.data._id).length, 1);

    const other = await checkout(rider, { key, expectedTotal: 10 });
    assert.deepEqual([other.status, other.body.code], [422, "IDEMPOTENCY_KEY_REUSED"]);
  });

  it("cinco a la vez con la misma clave: un solo pedido y una sola reserva", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 5 }, () => checkout(rider, { key })));
    assert.deepEqual(responses.map((response) => response.status), [201, 201, 201, 201, 201], JSON.stringify(responses.map((r) => r.body)));
    const ids = new Set(responses.map((response) => response.body.data._id));
    assert.equal(ids.size, 1);
    assert.equal(await Order.countDocuments({ userId: rider.id }), 1);
    const [orderId] = ids;
    // Todas fueron a la API con el mismo orderId: una sola reserva
    assert.ok(reservesOf(orderId).length >= 1);
    assert.equal([...t.stock.reservations.values()].filter((reservation) => reservation.userId === rider.id).length, 1);
    assert.equal(await Ticket.countDocuments({ orderId }), 3);
  });

  it("los errores de la API llegan tal cual y no se crea nada; la clave queda libre", async () => {
    const rider = await t.user();
    const empty = await checkout(rider);
    assert.deepEqual([empty.status, empty.body], [409, reserveExample("CART_EMPTY").body]);

    t.stock.fillCart(rider.id);
    const changed = await checkout(rider, { expectedTotal: 100 });
    assert.deepEqual([changed.status, changed.body.code, changed.body.details], [409, "CART_TOTAL_CHANGED", [{ field: "expectedTotal", message: "the cart total is now 223.5" }]]);

    for (const code of ["CART_NOT_READY", "OWN_EXPERIENCE", "BOOKING_ALREADY_EXISTS", "NOT_ENOUGH_SEATS"]) {
      t.stock.fail("reserve", code);
      const key = randomUUID();
      const response = await checkout(rider, { key });
      const expected = reserveExample(code);
      assert.deepEqual([response.status, response.body], [expected.status, expected.body], code);
      assert.equal(await CheckoutRequest.countDocuments({ key }), 0, code);
    }
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);

    // La misma clave de un 409, ya arreglado el carrito: ahora sí
    t.stock.fail("reserve", "CART_NOT_READY");
    const key = randomUUID();
    assert.equal((await checkout(rider, { key })).status, 409);
    assert.equal((await checkout(rider, { key })).status, 201);
  });

  it("API caída: 503 STOCK_UNAVAILABLE; el reintento con la misma clave usa el mismo orderId", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const key = randomUUID();
    t.stock.fail("reserve", "down");
    const down = await checkout(rider, { key });
    assert.deepEqual([down.status, down.body.code], [503, "STOCK_UNAVAILABLE"]);
    const pending = await CheckoutRequest.findOne({ key }).lean();
    assert.equal(pending.state, "in_progress");
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);

    const retry = await checkout(rider, { key });
    assert.equal(retry.status, 201);
    assert.equal(retry.body.data._id, String(pending.orderId));
    assert.equal(reservesOf(pending.orderId).length, 2);
  });

  it("la API apartó pero la respuesta se perdió (o tardó): el reintento recibe la misma reserva, sin apartar dos veces", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    for (const kind of ["lostResponse", "timeout"]) {
      const key = randomUUID();
      if (kind === "timeout") t.stock.fillCart(rider.id);
      t.stock.fail("reserve", kind);
      const lost = await checkout(rider, { key });
      assert.deepEqual([lost.status, lost.body.code], [503, "STOCK_UNAVAILABLE"], kind);
      const retry = await checkout(rider, { key });
      assert.equal(retry.status, 201, kind);
      assert.equal(t.stock.reservations.get(retry.body.data._id).state, "held");
    }
    assert.equal(await Order.countDocuments({ userId: rider.id }), 2);
  });

  it("si falla el paso 3, se sueltan las plazas (release compensation) y la clave queda libre", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const key = randomUUID();
    t.stock.fail("reserve", "invalidSnapshot");
    const failed = await checkout(rider, { key });
    assert.equal(failed.status, 500);
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);
    assert.equal(await Ticket.countDocuments({ userId: rider.id }), 0);
    assert.equal(await CheckoutRequest.countDocuments({ key }), 0);

    const release = t.stock.calls.findLast((call) => call.op === "release");
    assert.equal(release.body.reason, "compensation");
    assert.equal(t.stock.reservations.get(release.orderId).state, "released");
  });

  it("si falla el paso 3 y la API tampoco responde al release, no rompe nada más (la red de seguridad de la API las suelta)", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    t.stock.fail("reserve", "invalidSnapshot");
    t.stock.fail("release", "down");
    const failed = await checkout(rider);
    assert.equal(failed.status, 500);
    const release = t.stock.calls.findLast((call) => call.op === "release");
    assert.equal(t.stock.reservations.get(release.orderId).state, "held");
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);
  });
});
