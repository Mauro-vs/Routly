import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";
import { Order } from "./models/order.model.js";
import { Payment } from "./models/payment.model.js";
import { Ticket } from "./models/ticket.model.js";
import { CONTRACT_TOTAL_CENTS } from "./testing/fakeStockClient.js";
import { startDbApp } from "./testing/db.js";
import { holdersFor } from "./testing/holders.js";

// Después del checkout (fase 3): leer, cancelar y el barrido de caducados, con MongoDB y la API falsa
const TOTAL = CONTRACT_TOTAL_CENTS / 100;
let t;
let admin;
before(async () => {
  t = await startDbApp("orders");
  admin = await t.user({ role: "admin", name: "Admin" });
});
after(() => t?.stop());

async function newOrder(user = null) {
  const buyer = user ?? (await t.user());
  t.stock.fillCart(buyer.id);
  const response = await buyer.post("/payments/checkout", { expectedTotal: TOTAL, holders: holdersFor() }, { "idempotency-key": randomUUID() });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return { buyer, order: response.body.data };
}
const releasesOf = (orderId) => t.stock.calls.filter((call) => call.op === "release" && call.orderId === String(orderId));
const expire = (id) => Order.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 60 * 1000) });
const sweep = () => admin.post("/payments/admin/orders/expire");

describe("leer pedidos", () => {
  it("el mío sí; el de otro, 404 como si no existiera; el admin, cualquiera; id raro, 400", async () => {
    const { order } = await newOrder();
    const other = await t.user();
    const notMine = await other.get(`/payments/orders/${order._id}`);
    assert.deepEqual([notMine.status, notMine.body.code], [404, "ORDER_NOT_FOUND"]);
    assert.equal((await admin.get(`/payments/orders/${order._id}`)).body.data.code, order.code);
    assert.equal((await other.get("/payments/orders/no-es-un-id")).status, 400);
  });

  it("mis compras, de la más reciente a la más antigua, paginadas con X-Total-Count", async () => {
    const buyer = await t.user();
    const codes = [];
    for (let i = 0; i < 3; i++) codes.push((await newOrder(buyer)).order.code);
    const first = await buyer.get("/payments/orders/mine?limit=2");
    assert.equal(first.status, 200);
    assert.deepEqual([first.headers.get("x-total-count"), first.headers.get("x-page"), first.headers.get("x-limit")], ["3", "1", "2"]);
    assert.deepEqual(first.body.data.map((order) => order.code), [codes[2], codes[1]]);
    assert.ok(first.body.data.every((order) => order.items.length === 2 && order.payment.state === "pending" && order.tickets === undefined));
    const second = await buyer.get("/payments/orders/mine?limit=2&page=2");
    assert.deepEqual(second.body.data.map((order) => order.code), [codes[0]]);
    assert.equal((await buyer.get("/payments/orders/mine?limit=500")).status, 400);
  });
});

describe("cancelar", () => {
  it("el dueño cancela un pending: entradas y pago cancelados, plazas soltadas; otra vez, 409; otro, 404", async () => {
    const { buyer, order } = await newOrder();
    const other = await t.user();
    assert.equal((await other.patch(`/payments/orders/${order._id}/cancel`)).status, 404);
    // El admin no cancela pedidos de otros por aquí (los reembolsos son de la fase 4)
    assert.equal((await admin.patch(`/payments/orders/${order._id}/cancel`)).status, 404);

    const cancelled = await buyer.patch(`/payments/orders/${order._id}/cancel`);
    assert.equal(cancelled.status, 200);
    const data = cancelled.body.data;
    assert.deepEqual([data.state, data.stockState, data.payment.state], ["cancelled", "released", "cancelled"]);
    assert.ok(data.cancelledAt);
    assert.ok(data.tickets.every((ticket) => ticket.state === "cancelled"));
    assert.deepEqual(releasesOf(order._id).map((call) => call.body.reason), ["cancelled"]);
    assert.equal(t.stock.reservations.get(order._id).state, "released");

    const again = await buyer.patch(`/payments/orders/${order._id}/cancel`);
    assert.deepEqual([again.status, again.body.code], [409, "ORDER_NOT_PENDING"]);
    assert.equal(releasesOf(order._id).length, 1);
  });

  it("si la API no responde al cancelar, queda release_pending y el barrido lo suelta después", async () => {
    const { buyer, order } = await newOrder();
    t.stock.fail("release", "down");
    const cancelled = await buyer.patch(`/payments/orders/${order._id}/cancel`);
    assert.deepEqual([cancelled.status, cancelled.body.data.state, cancelled.body.data.stockState], [200, "cancelled", "release_pending"]);

    const swept = await sweep();
    assert.ok(swept.body.data.released >= 1);
    assert.equal((await Order.findById(order._id).lean()).stockState, "released");
    assert.deepEqual(releasesOf(order._id).map((call) => call.body.reason), ["cancelled", "cancelled"]);
  });
});

describe("el barrido", () => {
  it("solo el admin lo lanza a mano", async () => {
    const rider = await t.user();
    assert.equal((await rider.post("/payments/admin/orders/expire")).status, 403);
    assert.equal((await t.app.request("/payments/admin/orders/expire", { method: "POST" })).status, 401);
  });

  it("caduca los pending con el plazo pasado: entradas expired, pago cancelled, release expired en la API", async () => {
    const { order } = await newOrder();
    const { order: fresh } = await newOrder();
    await expire(order._id);

    const swept = await sweep();
    assert.equal(swept.status, 200);
    assert.ok(swept.body.data.expired >= 1);
    const saved = await Order.findById(order._id).lean();
    assert.deepEqual([saved.state, saved.stockState, saved.stockReleaseReason], ["expired", "released", "expired"]);
    assert.ok(saved.expiredAt);
    assert.equal((await Payment.findOne({ orderId: order._id }).lean()).state, "cancelled");
    assert.deepEqual((await Ticket.find({ orderId: order._id }).lean()).map((ticket) => ticket.state), ["expired", "expired", "expired"]);
    assert.deepEqual(releasesOf(order._id).map((call) => call.body.reason), ["expired"]);
    // El que aún está en plazo, intacto
    assert.equal((await Order.findById(fresh._id).lean()).state, "pending");
    assert.equal(releasesOf(fresh._id).length, 0);
  });

  it("si la API no responde, release_pending; el siguiente barrido lo reintenta y lo arregla", async () => {
    const { order } = await newOrder();
    await expire(order._id);
    t.stock.fail("release", "down");
    const first = await sweep();
    assert.ok(first.body.data.releasePending >= 1);
    assert.deepEqual(
      await Order.findById(order._id).lean().then((saved) => [saved.state, saved.stockState]),
      ["expired", "release_pending"]
    );
    assert.equal(t.stock.reservations.get(order._id).state, "held");

    const second = await sweep();
    assert.equal(second.body.data.releasePending, 0);
    assert.equal((await Order.findById(order._id).lean()).stockState, "released");
    assert.equal(t.stock.reservations.get(order._id).state, "released");
  });

  it("un pedido cancelado a la vez que el barrido se cierra una sola vez", async () => {
    const { buyer, order } = await newOrder();
    await expire(order._id);
    const [cancel] = await Promise.all([buyer.patch(`/payments/orders/${order._id}/cancel`), sweep()]);
    const saved = await Order.findById(order._id).lean();
    assert.ok(["expired", "cancelled"].includes(saved.state));
    assert.equal(cancel.status, saved.state === "cancelled" ? 200 : 409);
    assert.equal(releasesOf(order._id).length, 1);
  });
});

describe("convivencia con los pedidos viejos de la API (hasta la fase 4)", () => {
  it("un pedido de la API (sin stockState) en la misma colección: ni el barrido, ni mis compras, ni el detalle lo tocan", async () => {
    const buyer = await t.user();
    const apiOrderId = new mongoose.Types.ObjectId();
    // Como los guarda la API: sin stockState, con total en euros
    await Order.collection.insertOne({
      _id: apiOrderId,
      code: "RTL-ORD-261210-AP1AA",
      userId: new mongoose.Types.ObjectId(buyer.id),
      state: "pending",
      total: 50,
      totalCents: 5000,
      totalItems: 1,
      currency: "EUR",
      expiresAt: new Date(Date.now() - 60 * 60 * 1000),
      lockVersion: 0,
      createdAt: new Date(),
      updatedAt: new Date(),
    });

    await sweep();
    const untouched = await Order.collection.findOne({ _id: apiOrderId });
    assert.deepEqual([untouched.state, untouched.stockState], ["pending", undefined]);
    assert.equal(releasesOf(apiOrderId).length, 0);
    assert.equal((await buyer.get("/payments/orders/mine")).headers.get("x-total-count"), "0");
    assert.equal((await buyer.get(`/payments/orders/${apiOrderId}`)).status, 404);
    assert.equal((await admin.get(`/payments/orders/${apiOrderId}`)).status, 404);
    assert.equal((await buyer.patch(`/payments/orders/${apiOrderId}/cancel`)).status, 404);
  });
});
