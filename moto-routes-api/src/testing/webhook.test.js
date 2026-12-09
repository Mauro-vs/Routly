import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, beforeEach, describe, test } from "node:test";
import { setStripeForTests } from "../config/stripe.js";
import { Departure } from "../models/departure.model.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { StripeEvent } from "../models/stripeEvent.model.js";
import { checkIntegrity } from "../services/integrity.service.js";
import { orderService } from "../services/order.service.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";
import { createFakeStripe, signWebhook } from "./fakeStripe.js";

// Pagos, fase 4: el webhook de Stripe (firmado con el SDK de verdad, con un Stripe falso detrás)
const SECRET = "whsec_test_routly";
let api;
let data;
let riders;
let stripe;
let previousSecret;
before(async () => {
  previousSecret = process.env.STRIPE_WEBHOOK_SECRET;
  process.env.STRIPE_WEBHOOK_SECRET = SECRET;
  api = await startApi("webhook");
  data = await seedBasics(api);
  riders = [];
  for (let i = 1; i <= 3; i++) {
    await api.post("/users", { name: `Hooked ${i}`, email: `hooked${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id });
    riders.push(await api.loginAs(`hooked${i}@example.com`));
  }
});
beforeEach(() => {
  stripe = createFakeStripe();
  setStripeForTests(stripe);
});
after(async () => {
  setStripeForTests(null);
  if (previousSecret === undefined) delete process.env.STRIPE_WEBHOOK_SECRET;
  else process.env.STRIPE_WEBHOOK_SECRET = previousSecret;
  await api?.stop();
});

let count = 0;
async function newDeparture({ capacity = 6, price = 40 } = {}) {
  count++;
  const start = 12 * DAY + count * 60 * 60 * 1000;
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
  const { seatsBooked, seatsHeld } = await Departure.findById(id).lean();
  return { seatsBooked, seatsHeld };
};

// Un pedido pending con su PaymentIntent ya creado. Devuelve { order, intentId }
async function startPaying(rider, departure, seats = 1) {
  const cart = (await rider.post("/cart/items", { departureId: departure._id, quantity: seats })).body.data;
  const created = await rider.post("/orders", { expectedTotal: cart.total });
  assert.equal(created.status, 201, JSON.stringify(created.body));
  const order = created.body.data;
  assert.equal((await rider.post(`/payments/${order._id}/intent`)).status, 200);
  const { stripePaymentIntentId } = await Payment.findOne({ orderId: order._id }).lean();
  return { order, intentId: stripePaymentIntentId };
}

// El evento de Stripe con el PaymentIntent tal como está ahora en el falso
const eventFor = (type, intentId) => ({ id: `evt_${randomUUID()}`, object: "event", type, data: { object: structuredClone(stripe.intents.get(intentId)) } });

function send(event, { secret = SECRET, signature, body } = {}) {
  const signed = signWebhook(event, secret);
  return api.anonymous.post("/payments/webhook", body ?? signed.body, { "stripe-signature": signature ?? signed.signature });
}

const orderOf = (rider, order) => rider.get(`/orders/${order._id}`).then((response) => response.body.data);

describe("la firma", () => {
  test("sin firma, con otra clave o con el body cambiado: 400 WEBHOOK_SIGNATURE_INVALID, y no toca nada", async () => {
    const departure = await newDeparture();
    const { order, intentId } = await startPaying(riders[0], departure);
    stripe.setStatus(intentId, "succeeded");
    const event = eventFor("payment_intent.succeeded", intentId);

    const tampered = signWebhook(event, SECRET);
    for (const response of [
      await api.anonymous.post("/payments/webhook", JSON.stringify(event)),
      await send(event, { secret: "whsec_otra" }),
      await send(event, { signature: tampered.signature, body: tampered.body.replace("succeeded", "succeeded ") }),
    ]) {
      assert.deepEqual([response.status, response.body.code], [400, "WEBHOOK_SIGNATURE_INVALID"]);
    }
    assert.equal((await orderOf(riders[0], order)).state, "pending");
    assert.equal(await StripeEvent.countDocuments({ eventId: event.id }), 0);
  });

  test("sin STRIPE_WEBHOOK_SECRET: 503 WEBHOOK_UNAVAILABLE", async () => {
    delete process.env.STRIPE_WEBHOOK_SECRET;
    try {
      const response = await send({ id: "evt_x", type: "payment_intent.succeeded", data: { object: {} } });
      assert.deepEqual([response.status, response.body.code], [503, "WEBHOOK_UNAVAILABLE"]);
    } finally {
      process.env.STRIPE_WEBHOOK_SECRET = SECRET;
    }
  });
});

describe("los eventos", () => {
  test("succeeded: confirma el pedido sin que la web llame a /confirm", async () => {
    const departure = await newDeparture({ capacity: 5 });
    const { order, intentId } = await startPaying(riders[0], departure, 2);
    stripe.setStatus(intentId, "succeeded");
    const event = eventFor("payment_intent.succeeded", intentId);

    const response = await send(event);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual(response.body, { received: true });
    const paid = await orderOf(riders[0], order);
    assert.deepEqual([paid.state, paid.payment.state, paid.bookings[0].state], ["paid", "paid", "confirmed"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });
    const recorded = await StripeEvent.findOne({ eventId: event.id }).lean();
    assert.deepEqual([recorded.type, recorded.paymentIntentId], ["payment_intent.succeeded", intentId]);
    assert.ok(recorded.expiresAt > new Date(Date.now() + 29 * DAY));

    // Y la web, que llega después, ve el pedido pagado
    assert.equal((await riders[0].post(`/payments/${order._id}/confirm`)).body.data.state, "paid");
  });

  test("el mismo evento dos veces, una detrás de otra y a la vez: se trata una sola", async () => {
    const departure = await newDeparture({ capacity: 5 });
    const { intentId } = await startPaying(riders[1], departure, 2);
    stripe.setStatus(intentId, "succeeded");
    const event = eventFor("payment_intent.succeeded", intentId);

    const responses = [...(await Promise.all([send(event), send(event), send(event)])), await send(event)];
    assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 200]);
    assert.equal(await StripeEvent.countDocuments({ eventId: event.id }), 1);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });
  });

  test("el webhook y /confirm a la vez: una sola confirmación", async () => {
    const departure = await newDeparture({ capacity: 5 });
    const { order, intentId } = await startPaying(riders[2], departure, 3);
    stripe.setStatus(intentId, "succeeded");
    const event = eventFor("payment_intent.succeeded", intentId);

    const [hook, web, again] = await Promise.all([
      send(event),
      riders[2].post(`/payments/${order._id}/confirm`),
      riders[2].post(`/payments/${order._id}/confirm`),
    ]);
    assert.deepEqual([hook.status, web.status, again.status], [200, 200, 200]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 3, seatsHeld: 0 });
    const paid = await orderOf(riders[2], order);
    assert.deepEqual(paid.bookings.map((booking) => booking.state), ["confirmed"]);
  });

  test("processing y payment_failed cambian el pago; el pedido sigue pending", async () => {
    const { order, intentId } = await startPaying(riders[0], await newDeparture());

    stripe.setStatus(intentId, "processing");
    assert.equal((await send(eventFor("payment_intent.processing", intentId))).status, 200);
    assert.equal((await orderOf(riders[0], order)).payment.state, "processing");

    stripe.setStatus(intentId, "requires_payment_method", { last_payment_error: { message: "Your card was declined." } });
    assert.equal((await send(eventFor("payment_intent.payment_failed", intentId))).status, 200);
    const failed = await orderOf(riders[0], order);
    assert.deepEqual([failed.state, failed.payment.state, failed.payment.lastError], ["pending", "failed", "Your card was declined."]);

    // Luego paga con otra tarjeta: el aviso de éxito lo confirma
    stripe.setStatus(intentId, "succeeded", { last_payment_error: null });
    assert.equal((await send(eventFor("payment_intent.succeeded", intentId))).status, 200);
    // Y un payment_failed viejo que llega tarde no toca un pago ya cobrado
    stripe.setStatus(intentId, "requires_payment_method", { last_payment_error: { message: "old" } });
    assert.equal((await send(eventFor("payment_intent.payment_failed", intentId))).status, 200);
    const paid = await orderOf(riders[0], order);
    assert.deepEqual([paid.state, paid.payment.state, paid.payment.lastError], ["paid", "paid", null]);
  });

  test("un tipo que no se trata, un PaymentIntent que no es de Routly o que no cuadra: 200 sin tocar nada", async () => {
    const ignored = { id: `evt_${randomUUID()}`, type: "customer.created", data: { object: { id: "cus_1" } } };
    assert.deepEqual((await send(ignored)).body, { received: true });
    assert.equal(await StripeEvent.countDocuments({ eventId: ignored.id }), 0);

    const foreign = { id: `evt_${randomUUID()}`, type: "payment_intent.succeeded", data: { object: { id: "pi_de_stripe_trigger", status: "succeeded", amount: 2000, currency: "usd", metadata: {} } } };
    assert.equal((await send(foreign)).status, 200);
    assert.equal(await StripeEvent.countDocuments({ eventId: foreign.id }), 1);

    const departure = await newDeparture();
    const { order, intentId } = await startPaying(riders[1], departure);
    stripe.setStatus(intentId, "succeeded", { amount: 1 });
    assert.equal((await send(eventFor("payment_intent.succeeded", intentId))).status, 200);
    assert.equal((await orderOf(riders[1], order)).state, "pending");
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 1 });
    await riders[1].patch(`/orders/${order._id}/cancel`);
  });

  test("pagó tarde y ya no caben: reembolso una sola vez, también con el evento repetido", async () => {
    const departure = await newDeparture({ capacity: 2 });
    const { order, intentId } = await startPaying(riders[0], departure, 2);
    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    stripe.setStatus(intentId, "succeeded");
    await orderService.expirePending();
    const other = await startPaying(riders[1], departure, 2);

    const event = eventFor("payment_intent.succeeded", intentId);
    const responses = await Promise.all([send(event), send(event)]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200]);
    assert.equal(stripe.refundsMade.length, 1);
    assert.equal(await StripeEvent.countDocuments({ eventId: event.id }), 1);
    const refunded = await orderOf(riders[0], order);
    assert.deepEqual([refunded.state, refunded.payment.state], ["expired", "refunded"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 2 });
    await riders[1].patch(`/orders/${other.order._id}/cancel`);
  });

  test("el resto de la API sigue leyendo JSON, y el webhook no admite más de 100 kB", async () => {
    const departure = await newDeparture();
    const added = await riders[2].post("/cart/items", { departureId: departure._id, quantity: 1 });
    assert.equal(added.status, 201, JSON.stringify(added.body));
    assert.equal(added.body.data.totalItems, 1);
    await riders[2].delete("/cart");

    const big = await api.anonymous.post("/payments/webhook", JSON.stringify({ padding: "x".repeat(120 * 1024) }), { "stripe-signature": "t=1,v1=x" });
    assert.equal(big.status, 413);
  });

  test("después de todo, check:integrity no encuentra nada", async () => {
    assert.deepEqual(await checkIntegrity(), []);
  });
});
