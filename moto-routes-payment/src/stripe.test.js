import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { Order } from "./models/order.model.js";
import { Payment } from "./models/payment.model.js";
import { StripeEvent } from "./models/stripeEvent.model.js";
import { Ticket } from "./models/ticket.model.js";
import { TEST_WEBHOOK_SECRET, startDbApp } from "./testing/db.js";
import { holdersFor } from "./testing/holders.js";
import { CONTRACT_TOTAL_CENTS } from "./testing/fakeStockClient.js";
import { signWebhook } from "./testing/fakeStripe.js";
import { createPaymentService } from "./services/payment.service.js";

// Pagar con Stripe (fase 4, movido desde la API): el PaymentIntent, confirmar, el webhook, el pago
// tardío, los reembolsos del admin y la reconciliación. Con MongoDB, la API falsa y Stripe falso
const TOTAL = CONTRACT_TOTAL_CENTS / 100;
let t;
let admin;
before(async () => {
  t = await startDbApp("stripe");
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

// Un pedido con su PaymentIntent ya cobrado en Stripe (como si el rider hubiera pagado)
async function paidInStripe(user = null) {
  const { buyer, order } = await newOrder(user);
  const intent = await buyer.post(`/payments/orders/${order._id}/intent`);
  assert.equal(intent.status, 200, JSON.stringify(intent.body));
  const { stripePaymentIntentId: pi } = await Payment.findOne({ orderId: order._id }).lean();
  t.stripe.setStatus(pi, "succeeded");
  return { buyer, order, pi };
}

const confirmsOf = (orderId) => t.stock.calls.filter((call) => call.op === "confirm" && call.orderId === String(orderId));
const expire = (id) => Order.updateOne({ _id: id }, { expiresAt: new Date(Date.now() - 60 * 1000) });
const event = (type, intent, id = `evt_${randomUUID()}`) => ({ id, object: "event", type, data: { object: intent } });

async function sendWebhook(payload, { secret = TEST_WEBHOOK_SECRET, tamper = false } = {}) {
  const { body, signature } = signWebhook(payload, secret);
  return t.app.request("/payments/webhook", {
    method: "POST",
    headers: { "content-type": "application/json", "stripe-signature": signature },
    body: tamper ? body.replace('"type"', '"type" ') : body,
  });
}

describe("el PaymentIntent", () => {
  it("se crea con el importe del pedido y se reutiliza: dos veces o a la vez, uno solo", async () => {
    const { buyer, order } = await newOrder();
    const [first, second] = await Promise.all([buyer.post(`/payments/orders/${order._id}/intent`), buyer.post(`/payments/orders/${order._id}/intent`)]);
    assert.equal(first.status, 200);
    assert.equal(first.body.data.clientSecret, second.body.data.clientSecret);
    assert.equal(first.body.data.amountCents, CONTRACT_TOTAL_CENTS);
    const again = await buyer.post(`/payments/orders/${order._id}/intent`, undefined, { "x-request-id": randomUUID() });
    assert.equal(again.body.data.clientSecret, first.body.data.clientSecret);
    const mine = [...t.stripe.intents.values()].filter((intent) => intent.metadata.orderId === String(order._id));
    assert.equal(mine.length, 1);
    assert.deepEqual([mine[0].amount, mine[0].currency, mine[0].metadata.orderCode], [CONTRACT_TOTAL_CENTS, "eur", order.code]);
    // El X-Request-Id de la petición viaja a Stripe
    assert.match(mine[0].metadata.requestId, /^[0-9a-f-]{36}$/);
  });

  it("errores: de otro (404), no pending (409), caducado (409), admin (403), Stripe caído (502)", async () => {
    const { buyer, order } = await newOrder();
    const other = await t.user();
    assert.equal((await other.post(`/payments/orders/${order._id}/intent`)).body.code, "ORDER_NOT_FOUND");
    assert.equal((await admin.post(`/payments/orders/${order._id}/intent`)).status, 403);
    t.stripe.setDown(true);
    const down = await buyer.post(`/payments/orders/${order._id}/intent`);
    t.stripe.setDown(false);
    assert.deepEqual([down.status, down.body.code], [502, "PAYMENT_PROVIDER_ERROR"]);
    await expire(order._id);
    assert.equal((await buyer.post(`/payments/orders/${order._id}/intent`)).body.code, "ORDER_EXPIRED");
    await buyer.patch(`/payments/orders/${order._id}/cancel`);
    assert.equal((await buyer.post(`/payments/orders/${order._id}/intent`)).body.code, "ORDER_NOT_PENDING");
  });

  it("sin STRIPE_SECRET_KEY: 503 PAYMENTS_UNAVAILABLE (y sin STRIPE_WEBHOOK_SECRET, el webhook 503)", async () => {
    const service = createPaymentService({ stripe: null, orderService: {} });
    await assert.rejects(service.reconcile(), (error) => error.status === 503 && error.code === "PAYMENTS_UNAVAILABLE");
    assert.throws(() => service.verifyWebhook(Buffer.from("{}"), "t=1,v1=x"), (error) => error.status === 503 && error.code === "WEBHOOK_UNAVAILABLE");
  });
});

describe("confirmar el pago", () => {
  it("cobrado: confirm en la API, entradas valid, pago y pedido pagados; otra vez, lo mismo", async () => {
    const { buyer, order } = await paidInStripe();
    const response = await buyer.post(`/payments/orders/${order._id}/confirm`);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const data = response.body.data;
    assert.deepEqual([data.state, data.stockState, data.payment.state], ["paid", "confirmed", "paid"]);
    assert.ok(data.tickets.every((ticket) => ticket.state === "valid"));
    assert.equal(t.stock.reservations.get(String(order._id)).state, "confirmed");
    const again = await buyer.post(`/payments/orders/${order._id}/confirm`);
    assert.equal(again.status, 200);
    assert.equal(confirmsOf(order._id).length, 1);
  });

  it("cinco /confirm y el webhook a la vez: se paga una sola vez", async () => {
    const { buyer, order, pi } = await paidInStripe();
    const intent = t.stripe.intents.get(pi);
    const responses = await Promise.all([
      ...Array.from({ length: 5 }, () => buyer.post(`/payments/orders/${order._id}/confirm`)),
      sendWebhook(event("payment_intent.succeeded", intent)),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 200, 200, 200]);
    const stored = await Order.findById(order._id).lean();
    assert.deepEqual([stored.state, stored.stockState], ["paid", "confirmed"]);
    assert.equal(await Ticket.countDocuments({ orderId: order._id, state: "valid" }), 3);
    assert.ok(confirmsOf(order._id).length >= 1);
    assert.equal(t.stock.reservations.get(String(order._id)).state, "confirmed");
  });

  it("processing (202), rechazada (402 y luego otra tarjeta), cancelado y por completar (409)", async () => {
    const { buyer, order } = await newOrder();
    await buyer.post(`/payments/orders/${order._id}/intent`);
    const { stripePaymentIntentId: pi } = await Payment.findOne({ orderId: order._id }).lean();
    const confirm = () => buyer.post(`/payments/orders/${order._id}/confirm`);

    assert.equal((await confirm()).body.code, "PAYMENT_NOT_COMPLETED");
    t.stripe.setStatus(pi, "processing");
    const processing = await confirm();
    assert.deepEqual([processing.status, processing.body.data.payment.state], [202, "processing"]);
    t.stripe.setStatus(pi, "requires_payment_method", { last_payment_error: { message: "Your card was declined." } });
    const declined = await confirm();
    assert.deepEqual([declined.status, declined.body.code], [402, "PAYMENT_FAILED"]);
    assert.equal((await buyer.get(`/payments/orders/${order._id}`)).body.data.payment.lastError, "Your card was declined.");
    t.stripe.setStatus(pi, "succeeded", { last_payment_error: null });
    assert.equal((await confirm()).body.data.state, "paid");

    const { buyer: other, order: second } = await newOrder();
    await other.post(`/payments/orders/${second._id}/intent`);
    const { stripePaymentIntentId: cancelledPi } = await Payment.findOne({ orderId: second._id }).lean();
    t.stripe.setStatus(cancelledPi, "canceled");
    assert.equal((await other.post(`/payments/orders/${second._id}/confirm`)).body.code, "PAYMENT_CANCELLED");
  });

  it("sin intent, 409 PAYMENT_NOT_STARTED; un PaymentIntent que no cuadra no confirma nada", async () => {
    const { buyer, order, pi } = await paidInStripe();
    t.stripe.setStatus(pi, "succeeded", { amount: 1 });
    assert.equal((await buyer.post(`/payments/orders/${order._id}/confirm`)).body.code, "PAYMENT_MISMATCH");
    assert.equal((await Order.findById(order._id).lean()).state, "pending");
    const { buyer: other, order: second } = await newOrder();
    assert.equal((await other.post(`/payments/orders/${second._id}/confirm`)).body.code, "PAYMENT_NOT_STARTED");
  });

  it("la API caída al confirmar: 503 y no se guarda nada; al volver, se paga", async () => {
    const { buyer, order } = await paidInStripe();
    t.stock.fail("confirm", "down");
    const down = await buyer.post(`/payments/orders/${order._id}/confirm`);
    assert.deepEqual([down.status, down.body.code], [503, "STOCK_UNAVAILABLE"]);
    assert.equal((await Order.findById(order._id).lean()).state, "pending");
    assert.equal((await buyer.post(`/payments/orders/${order._id}/confirm`)).body.data.state, "paid");
  });
});

describe("caducar y pagos tardíos", () => {
  it("al caducar se cancela el PaymentIntent en Stripe", async () => {
    const { buyer, order } = await newOrder();
    await buyer.post(`/payments/orders/${order._id}/intent`);
    const { stripePaymentIntentId: pi } = await Payment.findOne({ orderId: order._id }).lean();
    await expire(order._id);
    await admin.post("/payments/admin/orders/expire");
    assert.ok(t.stripe.cancelled.includes(pi));
  });

  it("pagó tarde y aún caben: confirm con late y se paga igual", async () => {
    const { buyer, order } = await paidInStripe();
    await expire(order._id);
    await admin.post("/payments/admin/orders/expire");
    assert.equal((await Order.findById(order._id).lean()).state, "expired");
    const response = await buyer.post(`/payments/orders/${order._id}/confirm`);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual([response.body.data.state, response.body.data.stockState], ["paid", "confirmed"]);
    assert.deepEqual(confirmsOf(order._id).at(-1).body, { late: true });
    assert.ok(response.body.data.tickets.every((ticket) => ticket.state === "valid"));
  });

  it("pagó tarde y ya no caben: reembolso una sola vez, por /confirm y por el webhook repetido", async () => {
    const { buyer, order, pi } = await paidInStripe();
    await expire(order._id);
    await admin.post("/payments/admin/orders/expire");
    t.stock.seatsGone(order._id);
    const response = await buyer.post(`/payments/orders/${order._id}/confirm`);
    assert.deepEqual([response.status, response.body.code], [409, "PAYMENT_REFUNDED"]);
    const intent = t.stripe.intents.get(pi);
    const sent = event("payment_intent.succeeded", intent);
    assert.equal((await sendWebhook(sent)).status, 200);
    assert.equal((await sendWebhook(sent)).status, 200);
    assert.equal(t.stripe.refundsMade.filter((refund) => refund.payment_intent === pi).length, 1);
    const payment = await Payment.findOne({ orderId: order._id }).lean();
    assert.equal(payment.state, "refunded");
    assert.equal((await Order.findById(order._id).lean()).state, "expired");
    assert.equal((await buyer.post(`/payments/orders/${order._id}/confirm`)).body.code, "PAYMENT_REFUNDED");
  });
});

describe("el webhook", () => {
  it("sin firma, con otra clave o con el body cambiado: 400 y no toca nada", async () => {
    const { order, pi } = await paidInStripe();
    const payload = event("payment_intent.succeeded", t.stripe.intents.get(pi));
    const unsigned = await t.app.request("/payments/webhook", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(payload) });
    assert.deepEqual([unsigned.status, unsigned.body.code], [400, "WEBHOOK_SIGNATURE_INVALID"]);
    assert.equal((await sendWebhook(payload, { secret: "whsec_otra" })).status, 400);
    assert.equal((await sendWebhook(payload, { tamper: true })).status, 400);
    assert.equal((await Order.findById(order._id).lean()).state, "pending");
  });

  it("succeeded paga sin /confirm, una sola vez aunque llegue repetido a la vez", async () => {
    const { order, pi } = await paidInStripe();
    const sent = event("payment_intent.succeeded", t.stripe.intents.get(pi));
    const responses = await Promise.all([sendWebhook(sent), sendWebhook(sent), sendWebhook(sent)]);
    assert.ok(responses.every((response) => response.status === 200));
    assert.equal((await Order.findById(order._id).lean()).state, "paid");
    assert.equal(await StripeEvent.countDocuments({ eventId: sent.id }), 1);
  });

  it("processing y payment_failed cambian el pago; otros tipos o PaymentIntents ajenos, 200 sin tocar nada", async () => {
    const { buyer, order } = await newOrder();
    await buyer.post(`/payments/orders/${order._id}/intent`);
    const { stripePaymentIntentId: pi } = await Payment.findOne({ orderId: order._id }).lean();
    const intent = t.stripe.intents.get(pi);
    await sendWebhook(event("payment_intent.processing", { ...intent, status: "processing" }));
    assert.equal((await Payment.findOne({ orderId: order._id }).lean()).state, "processing");
    await sendWebhook(event("payment_intent.payment_failed", { ...intent, status: "requires_payment_method", last_payment_error: { message: "Insufficient funds" } }));
    const failed = await Payment.findOne({ orderId: order._id }).lean();
    assert.deepEqual([failed.state, failed.lastError], ["failed", "Insufficient funds"]);
    assert.equal((await sendWebhook(event("charge.refunded", intent))).status, 200);
    assert.equal((await sendWebhook(event("payment_intent.succeeded", { ...intent, id: "pi_de_otro" }))).status, 200);
    assert.equal((await Order.findById(order._id).lean()).state, "pending");
  });

  it("la API caída: 500 para que Stripe lo repita, y el evento no queda como tratado", async () => {
    const { order, pi } = await paidInStripe();
    const sent = event("payment_intent.succeeded", t.stripe.intents.get(pi));
    t.stock.fail("confirm", "down");
    assert.equal((await sendWebhook(sent)).status, 503);
    assert.equal(await StripeEvent.countDocuments({ eventId: sent.id }), 0);
    assert.equal((await sendWebhook(sent)).status, 200);
    assert.equal((await Order.findById(order._id).lean()).state, "paid");
  });
});

describe("reembolsos del admin", () => {
  async function paidOrder() {
    const paid = await paidInStripe();
    assert.equal((await paid.buyer.post(`/payments/orders/${paid.order._id}/confirm`)).status, 200);
    const tickets = await Ticket.find({ orderId: paid.order._id }).sort({ startAt: 1, code: 1 }).lean();
    return { ...paid, tickets };
  }

  it("de una entrada: reembolso parcial en Stripe, release parcial en la API; repetido, nada más", async () => {
    const { order, pi, tickets } = await paidOrder();
    const [first] = tickets;
    const refund = () => admin.post(`/payments/admin/orders/${order._id}/refund`, { ticketIds: [String(first._id)], reason: "No puede venir" });
    const [one, two] = await Promise.all([refund(), refund()]);
    assert.deepEqual([one.status, two.status], [200, 200], JSON.stringify(one.body));
    const again = await refund();
    assert.equal(again.status, 200);

    assert.equal(t.stripe.refundsMade.filter((made) => made.payment_intent === pi).length, 1);
    assert.equal(t.stripe.refundsMade.find((made) => made.payment_intent === pi).amount, first.priceCents);
    const payment = await Payment.findOne({ orderId: order._id }).lean();
    assert.equal(payment.state, "partially_refunded");
    assert.equal(payment.refunds.length, 1);
    assert.ok(payment.refunds[0].stockReleased);
    const stored = await Order.findById(order._id).lean();
    assert.deepEqual([stored.state, stored.refundedCents], ["paid", first.priceCents]);
    assert.equal((await Ticket.findById(first._id).lean()).state, "refunded");
    const reservation = t.stock.reservations.get(String(order._id));
    assert.equal(reservation.state, "partially_released");
    const releases = t.stock.calls.filter((call) => call.op === "release" && call.orderId === String(order._id));
    assert.ok(releases.every((call) => call.body.releaseId === payment.refunds[0].refundId));
  });

  it("el resto: pedido refunded y plazas soltadas; ya no queda nada que devolver (409)", async () => {
    const { order, tickets } = await paidOrder();
    await admin.post(`/payments/admin/orders/${order._id}/refund`, { ticketIds: [String(tickets[0]._id)], reason: "Primera" });
    const rest = await admin.post(`/payments/admin/orders/${order._id}/refund`, { reason: "Se cancela la ruta" });
    assert.equal(rest.status, 200, JSON.stringify(rest.body));
    assert.deepEqual([rest.body.data.state, rest.body.data.stockState, rest.body.data.payment.state], ["refunded", "released", "refunded"]);
    assert.equal(rest.body.data.refundedCents, CONTRACT_TOTAL_CENTS);
    assert.equal(t.stock.reservations.get(String(order._id)).state, "released");
    const none = await admin.post(`/payments/admin/orders/${order._id}/refund`, { reason: "Otra vez" });
    assert.deepEqual([none.status, none.body.code], [409, "TICKETS_NOT_REFUNDABLE"]);
  });

  it("errores: sin motivo (400), no pagado (409), entrada de otro pedido (409), no admin (403)", async () => {
    const { buyer, order } = await newOrder();
    assert.equal((await admin.post(`/payments/admin/orders/${order._id}/refund`, {})).status, 400);
    assert.equal((await admin.post(`/payments/admin/orders/${order._id}/refund`, { reason: "Motivo" })).body.code, "ORDER_NOT_PAID");
    const paid = await paidOrder();
    const foreign = await Ticket.findOne({ orderId: order._id }).lean();
    const wrong = await admin.post(`/payments/admin/orders/${paid.order._id}/refund`, { ticketIds: [String(foreign._id)], reason: "Motivo" });
    assert.equal(wrong.body.code, "TICKETS_NOT_REFUNDABLE");
    assert.equal((await buyer.post(`/payments/admin/orders/${paid.order._id}/refund`, { reason: "Motivo" })).status, 403);
  });

  it("la API caída al soltar: el reembolso queda hecho y el barrido suelta las plazas después", async () => {
    const { order, tickets } = await paidOrder();
    t.stock.fail("release", "down");
    const response = await admin.post(`/payments/admin/orders/${order._id}/refund`, { ticketIds: [String(tickets[0]._id)], reason: "Motivo" });
    assert.equal(response.status, 200);
    assert.equal((await Payment.findOne({ orderId: order._id }).lean()).refunds[0].stockReleased, false);
    const swept = await admin.post("/payments/admin/orders/expire");
    assert.ok(swept.body.data.released >= 1);
    assert.equal((await Payment.findOne({ orderId: order._id }).lean()).refunds[0].stockReleased, true);
    assert.equal(t.stock.reservations.get(String(order._id)).state, "partially_released");
  });
});

describe("reconciliación", () => {
  it("un cobro sin webhook ni /confirm se paga; uno tardío sin plazas se reembolsa; repetirla no hace nada", async () => {
    const lost = await paidInStripe();
    const late = await paidInStripe();
    await expire(late.order._id);
    await admin.post("/payments/admin/orders/expire");
    t.stock.seatsGone(late.order._id);

    const first = await admin.post("/payments/admin/reconcile");
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.ok(first.body.data.paid >= 1 && first.body.data.refunded >= 1);
    assert.equal((await Order.findById(lost.order._id).lean()).state, "paid");
    assert.equal((await Payment.findOne({ orderId: late.order._id }).lean()).state, "refunded");

    const second = await admin.post("/payments/admin/reconcile");
    assert.deepEqual([second.body.data.paid, second.body.data.refunded], [0, 0]);
    assert.equal(t.stripe.refundsMade.filter((refund) => refund.payment_intent === late.pi).length, 1);
    assert.equal((await lost.buyer.post("/payments/admin/reconcile")).status, 403);
  });
});
