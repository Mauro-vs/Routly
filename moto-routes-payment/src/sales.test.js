import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import mongoose from "mongoose";
import { Order } from "./models/order.model.js";
import { Payment } from "./models/payment.model.js";
import { Ticket } from "./models/ticket.model.js";
import { buildTimeline, dayRange, salesCsv, startOfDay } from "./services/sales.service.js";
import { CONTRACT_TOTAL_CENTS } from "./testing/fakeStockClient.js";
import { startDbApp } from "./testing/db.js";
import { holdersFor } from "./testing/holders.js";

// Las ventas del panel (fase 9): listado con filtros, detalle con su línea de tiempo, cifras y CSV.
// Con MongoDB, la API falsa y Stripe falso
const TOTAL = CONTRACT_TOTAL_CENTS / 100;
let t;
let admin;
before(async () => {
  t = await startDbApp("sales");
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

async function paidOrder(user = null) {
  const { buyer, order } = await newOrder(user);
  assert.equal((await buyer.post(`/payments/orders/${order._id}/intent`)).status, 200);
  const { stripePaymentIntentId: pi } = await Payment.findOne({ orderId: order._id }).lean();
  t.stripe.setStatus(pi, "succeeded");
  assert.equal((await buyer.post(`/payments/orders/${order._id}/confirm`)).status, 200);
  const tickets = await Ticket.find({ orderId: order._id }).sort({ startAt: 1, code: 1 }).lean();
  return { buyer, order, tickets };
}

describe("fechas de Madrid", () => {
  it("las 00:00 en Madrid, con horario de invierno y de verano; to incluye su día entero", () => {
    assert.equal(startOfDay("2026-01-15").toISOString(), "2026-01-14T23:00:00.000Z");
    assert.equal(startOfDay("2026-07-15").toISOString(), "2026-07-14T22:00:00.000Z");
    const range = dayRange({ from: "2026-03-28", to: "2026-03-29" });
    assert.deepEqual([range.$gte.toISOString(), range.$lt.toISOString()], ["2026-03-27T23:00:00.000Z", "2026-03-29T22:00:00.000Z"]);
    assert.equal(dayRange({}), null);
  });
});

describe("listado de ventas", () => {
  it("solo el admin; paginado con X-Total-Count; filtra por estado y por código, nombre o correo", async () => {
    const buyer = await t.user({ name: "Lucía Ventas" });
    const { order: paid } = await paidOrder(buyer);
    const { order: pending } = await newOrder(buyer);

    assert.equal((await buyer.get("/payments/admin/orders")).status, 403);

    const all = await admin.get("/payments/admin/orders?limit=1");
    assert.equal(all.status, 200);
    assert.equal(all.body.data.length, 1);
    assert.ok(Number(all.headers.get("x-total-count")) >= 2);
    assert.equal(all.body.data[0].code, pending.code, "el más reciente primero");

    const byName = await admin.get(`/payments/admin/orders?q=${encodeURIComponent("lucía ventas")}`);
    assert.deepEqual(byName.body.data.map((order) => order.code).sort(), [paid.code, pending.code].sort());
    assert.ok(byName.body.data.every((order) => order.items.length && order.payment && order.tickets === undefined));

    const paidOnly = await admin.get(`/payments/admin/orders?state=paid&q=${buyer.email}`);
    assert.deepEqual(paidOnly.body.data.map((order) => order.code), [paid.code]);
    const byCode = await admin.get(`/payments/admin/orders?q=${paid.code.toLowerCase()}`);
    assert.deepEqual(byCode.body.data.map((order) => order.code), [paid.code]);
    // Un texto con caracteres de expresión regular se busca tal cual
    assert.equal((await admin.get(`/payments/admin/orders?q=${encodeURIComponent(".*")}`)).body.data.length, 0);
  });

  it("filtra por días (createdAt); fechas mal o al revés, 400", async () => {
    const { order } = await newOrder();
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(order._id)) }, { $set: { createdAt: new Date("2025-06-10T10:00:00Z") } });
    const inside = await admin.get("/payments/admin/orders?from=2025-06-10&to=2025-06-10");
    assert.deepEqual(inside.body.data.map((one) => one.code), [order.code]);
    assert.equal((await admin.get("/payments/admin/orders?from=2025-06-11")).body.data.some((one) => one.code === order.code), false);
    assert.equal((await admin.get("/payments/admin/orders?from=10-06-2025")).status, 400);
    assert.equal((await admin.get("/payments/admin/orders?from=2025-06-12&to=2025-06-10")).status, 400);
    assert.equal((await admin.get("/payments/admin/orders?state=otro")).status, 400);
    assert.equal((await admin.get("/payments/admin/orders?limit=500")).status, 400);
  });
});

describe("detalle de una venta", () => {
  it("con las entradas, el check-in y la línea de tiempo: creado, pagado, reembolso y entrada", async () => {
    const { order, tickets } = await paidOrder();
    const [first, second] = tickets;
    await Ticket.updateOne({ _id: second._id }, { state: "checked_in", checkedInAt: new Date(Date.now() + 60_000), checkInMethod: "qr" });
    const refunded = await admin.post(`/payments/admin/orders/${order._id}/refund`, { ticketIds: [String(first._id)], reason: "No puede venir" });
    assert.equal(refunded.status, 200, JSON.stringify(refunded.body));

    const detail = await admin.get(`/payments/admin/orders/${order._id}`);
    assert.equal(detail.status, 200);
    const data = detail.body.data;
    assert.equal(data.code, order.code);
    assert.equal(data.tickets.length, tickets.length);
    const inside = data.tickets.find((ticket) => ticket._id === String(second._id));
    assert.deepEqual([inside.state, inside.checkInMethod], ["checked_in", "qr"]);
    assert.equal(data.tickets.find((ticket) => ticket._id === String(first._id)).state, "refunded");
    assert.equal(JSON.stringify(data).includes("documentHash"), false);

    const types = data.timeline.map((event) => event.type);
    assert.deepEqual(types.slice(0, 2), ["created", "paid"]);
    const refund = data.timeline.find((event) => event.type === "refund");
    assert.deepEqual([refund.amountCents, refund.reason, refund.ticketCodes], [first.priceCents, "No puede venir", [first.code]]);
    assert.equal(data.timeline.at(-1).type, "check_in");
    assert.ok(data.timeline.every((event, i, all) => i === 0 || new Date(all[i - 1].at) <= new Date(event.at)));
  });

  it("uno que no existe, 404; un id raro, 400; un rider, 403", async () => {
    assert.deepEqual([(await admin.get("/payments/admin/orders/aaaaaaaaaaaaaaaaaaaaaaaa")).status, (await admin.get("/payments/admin/orders/no-es-un-id")).status], [404, 400]);
    const rider = await t.user();
    assert.equal((await rider.get("/payments/admin/orders/aaaaaaaaaaaaaaaaaaaaaaaa")).status, 403);
  });

  it("la línea de tiempo de un pedido caducado y de un pago rechazado", () => {
    const createdAt = new Date("2026-12-01T10:00:00Z");
    const expiredAt = new Date("2026-12-01T10:15:00Z");
    const failedAt = new Date("2026-12-01T10:05:00Z");
    const timeline = buildTimeline({ createdAt, expiredAt, totalCents: 1000 }, { payment: { state: "failed", lastError: "Your card was declined.", updatedAt: failedAt, refunds: [] } });
    assert.deepEqual(timeline.map((event) => event.type), ["created", "payment_failed", "expired"]);
    assert.equal(timeline[1].detail, "Your card was declined.");
  });
});

describe("cifras", () => {
  it("lo cobrado en el rango (por paidAt): bruto, reembolsado, neto, medio, por día y por estado", async () => {
    // Un rango de días propio para no contar los pedidos de los otros tests
    const { order, tickets } = await paidOrder();
    await admin.post(`/payments/admin/orders/${order._id}/refund`, { ticketIds: [String(tickets[0]._id)], reason: "Baja" });
    const { order: other } = await paidOrder();
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(order._id)) }, { $set: { paidAt: new Date("2024-02-10T12:00:00Z"), createdAt: new Date("2024-02-10T11:00:00Z") } });
    await Order.collection.updateOne({ _id: new mongoose.Types.ObjectId(String(other._id)) }, { $set: { paidAt: new Date("2024-02-11T09:00:00Z"), createdAt: new Date("2024-02-11T08:50:00Z") } });

    const stats = await admin.get("/payments/admin/orders/stats?from=2024-02-01&to=2024-02-29");
    assert.equal(stats.status, 200, JSON.stringify(stats.body));
    const data = stats.body.data;
    assert.deepEqual(
      [data.orders, data.grossCents, data.refundedCents, data.netCents, data.averageCents, data.refundedOrders],
      [2, 2 * CONTRACT_TOTAL_CENTS, tickets[0].priceCents, 2 * CONTRACT_TOTAL_CENTS - tickets[0].priceCents, CONTRACT_TOTAL_CENTS, 1]
    );
    assert.deepEqual(data.byDay.map((day) => [day.date, day.orders]), [["2024-02-10", 1], ["2024-02-11", 1]]);
    assert.equal(data.byState.paid, 2);
    assert.equal(data.byState.pending, 0);
    assert.equal((await admin.get("/payments/admin/orders/stats?from=2024-03-01&to=2024-03-31")).body.data.orders, 0);
  });
});

describe("CSV", () => {
  it("con los filtros del listado, ; y coma decimal y sin fórmulas", async () => {
    const buyer = await t.user({ name: "=HYPERLINK(\"x\")" });
    const { order } = await paidOrder(buyer);
    const response = await t.app.request(`/payments/admin/orders.csv?q=${order.code}`, { headers: { authorization: `Bearer ${admin.token}` } });
    assert.equal(response.status, 200);
    assert.match(response.headers.get("content-type"), /^text\/csv/);
    assert.match(response.headers.get("content-disposition"), /attachment; filename="ventas-\d{4}-\d{2}-\d{2}\.csv"/);
    assert.equal(response.headers.get("x-truncated"), "false");
    const text = response.body;
    // fetch quita el BOM al leer el texto: lo comprueba el test de salesCsv
    assert.ok(text.startsWith("Pedido;Creado;Pagado;Estado"));
    const [, row] = text.trim().split("\r\n");
    assert.ok(row.startsWith(`${order.code};`));
    assert.ok(row.includes(`;${(CONTRACT_TOTAL_CENTS / 100).toFixed(2).replace(".", ",")};0,00;`));
    assert.ok(row.includes(`;"'=HYPERLINK(""x"")";`), row);
    assert.equal((await buyer.get("/payments/admin/orders.csv")).status, 403);
  });

  it("salesCsv: BOM, comillas, saltos de línea y el neto solo de lo cobrado", () => {
    const csv = salesCsv(
      [{ _id: "o1", code: "RTL-ORD-261201-AAAAA", state: "expired", createdAt: new Date("2026-12-01T10:00:00Z"), paidAt: null, buyer: { name: "Ana; Pérez", email: "ana@x.es" }, totalItems: 2, totalCents: 12345, refundedCents: 0 }],
      { items: [{ orderId: "o1", experienceTitle: "Ruta\n\"larga\"" }] }
    );
    assert.equal(csv.charCodeAt(0), 0xfeff);
    const row = csv.slice(1).split("\r\n")[1];
    assert.equal(row, 'RTL-ORD-261201-AAAAA;2026-12-01 11:00;;expired;;"Ana; Pérez";ana@x.es;"Ruta\n""larga""";2;123,45;0,00;0,00');
  });
});
