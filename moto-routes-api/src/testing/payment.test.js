import assert from "node:assert/strict";
import { after, before, beforeEach, describe, test } from "node:test";
import { setStripeForTests } from "../config/stripe.js";
import { Departure } from "../models/departure.model.js";
import { Order } from "../models/order.model.js";
import { Payment } from "../models/payment.model.js";
import { checkIntegrity } from "../services/integrity.service.js";
import { orderService } from "../services/order.service.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";
import { createFakeStripe } from "./fakeStripe.js";

// Pagos, fase 3: Stripe como capa de pago (con un Stripe falso: nunca se llama al de verdad)
let api;
let data;
let riders;
let stripe;
before(async () => {
  api = await startApi("payment");
  data = await seedBasics(api);
  riders = [];
  for (let i = 1; i <= 3; i++) {
    await api.post("/users", { name: `Payer ${i}`, email: `payer${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id });
    riders.push(await api.loginAs(`payer${i}@example.com`));
  }
});
beforeEach(() => {
  stripe = createFakeStripe();
  setStripeForTests(stripe);
});
after(async () => {
  setStripeForTests(null);
  await api?.stop();
});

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
  const { seatsBooked, seatsHeld } = await Departure.findById(id).lean();
  return { seatsBooked, seatsHeld };
};

// Un pedido pending del rider con esa salida
async function newOrder(rider, departure, seats = 1) {
  const cart = (await rider.post("/cart/items", { departureId: departure._id, quantity: seats })).body.data;
  const response = await rider.post("/orders", { expectedTotal: cart.total });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body.data;
}

const intent = (rider, order) => rider.post(`/payments/${order._id}/intent`);
const confirm = (rider, order) => rider.post(`/payments/${order._id}/confirm`);
const intentIdOf = async (order) => (await Payment.findOne({ orderId: order._id }).lean()).stripePaymentIntentId;

describe("el PaymentIntent", () => {
  test("se crea con el importe del pedido y se reutiliza: dos veces o a la vez, uno solo", async () => {
    const departure = await newDeparture({ price: 89.5 });
    const order = await newOrder(riders[0], departure, 2);
    const first = await intent(riders[0], order);
    assert.equal(first.status, 200, JSON.stringify(first.body));
    assert.deepEqual(Object.keys(first.body.data).sort(), ["amountCents", "clientSecret", "currency", "expiresAt"]);
    assert.equal(first.body.data.amountCents, 17900);

    const [a, b] = await Promise.all([intent(riders[0], order), intent(riders[0], order)]);
    assert.equal(a.body.data.clientSecret, first.body.data.clientSecret);
    assert.equal(b.body.data.clientSecret, first.body.data.clientSecret);
    assert.equal(stripe.intents.size, 1);

    const created = [...stripe.intents.values()][0];
    assert.deepEqual([created.amount, created.currency, created.metadata.orderId, created.metadata.orderCode], [17900, "eur", order._id, order.code]);
    assert.equal(await intentIdOf(order), created.id);
  });

  test("dos peticiones a la vez antes de tener PaymentIntent: Stripe devuelve el mismo (misma clave)", async () => {
    const order = await newOrder(riders[1], await newDeparture());
    const responses = await Promise.all([intent(riders[1], order), intent(riders[1], order), intent(riders[1], order)]);
    assert.deepEqual(responses.map((response) => response.status), [200, 200, 200]);
    assert.equal(new Set(responses.map((response) => response.body.data.clientSecret)).size, 1);
    assert.equal(stripe.intents.size, 1);
  });

  test("uno que no cuadra con el pedido no se reutiliza (PAYMENT_MISMATCH)", async () => {
    const order = await newOrder(riders[2], await newDeparture());
    await intent(riders[2], order);
    stripe.setStatus(await intentIdOf(order), "requires_payment_method", { amount: 1 });
    assert.equal((await intent(riders[2], order)).body.code, "PAYMENT_MISMATCH");
  });

  test("errores: de otro (404), no pending (409), caducado (409), admin (403), Stripe caído (502), sin clave (503)", async () => {
    const order = await newOrder(riders[0], await newDeparture());
    assert.equal((await intent(riders[1], order)).body.code, "ORDER_NOT_FOUND");
    assert.equal((await api.post(`/payments/${order._id}/intent`)).status, 403);
    assert.equal((await api.anonymous.post(`/payments/${order._id}/intent`)).status, 401);
    assert.equal((await riders[0].post("/payments/no-es-un-id/intent")).status, 400);

    stripe.setDown(true);
    const down = await intent(riders[0], order);
    assert.deepEqual([down.status, down.body.code], [502, "PAYMENT_PROVIDER_ERROR"]);
    stripe.setDown(false);

    setStripeForTests(null);
    const previous = process.env.STRIPE_SECRET_KEY;
    delete process.env.STRIPE_SECRET_KEY;
    const unavailable = await intent(riders[0], order);
    assert.deepEqual([unavailable.status, unavailable.body.code], [503, "PAYMENTS_UNAVAILABLE"]);
    if (previous !== undefined) process.env.STRIPE_SECRET_KEY = previous;
    setStripeForTests(stripe);

    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    assert.equal((await intent(riders[0], order)).body.code, "ORDER_EXPIRED");
    await riders[0].patch(`/orders/${order._id}/cancel`);
    assert.equal((await intent(riders[0], order)).body.code, "ORDER_NOT_PENDING");
  });
});

describe("confirmar el pago", () => {
  test("cobrado: reservas confirmadas, plazas de apartadas a reservadas, pedido y pago pagados", async () => {
    const departure = await newDeparture({ capacity: 6 });
    const order = await newOrder(riders[0], departure, 3);
    assert.equal((await confirm(riders[0], order)).body.code, "PAYMENT_NOT_STARTED");
    await intent(riders[0], order);
    stripe.setStatus(await intentIdOf(order), "succeeded");

    const response = await confirm(riders[0], order);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    const paid = response.body.data;
    assert.equal(paid.state, "paid");
    assert.ok(paid.paidAt);
    assert.equal(paid.payment.state, "paid");
    assert.deepEqual(paid.bookings.map((booking) => booking.state), ["confirmed"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 3, seatsHeld: 0 });

    // Otra vez: lo mismo, sin tocar nada
    const again = await confirm(riders[0], order);
    assert.equal(again.status, 200);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 3, seatsHeld: 0 });
    // Ya pagado: no hay intent nuevo
    assert.equal((await intent(riders[0], order)).body.code, "ORDER_NOT_PENDING");
  });

  test("cinco confirmaciones a la vez: las plazas se reservan una sola vez", async () => {
    const departure = await newDeparture({ capacity: 6 });
    const order = await newOrder(riders[1], departure, 2);
    await intent(riders[1], order);
    stripe.setStatus(await intentIdOf(order), "succeeded");
    const responses = await Promise.all(Array.from({ length: 5 }, () => confirm(riders[1], order)));
    assert.deepEqual(responses.map((response) => response.status), [200, 200, 200, 200, 200]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });
  });

  test("processing (202), rechazada (402, y luego otra tarjeta), cancelado y por completar (409)", async () => {
    const departure = await newDeparture();
    const order = await newOrder(riders[2], departure);
    await intent(riders[2], order);
    const id = await intentIdOf(order);

    // Sin pagar aún
    assert.equal((await confirm(riders[2], order)).body.code, "PAYMENT_NOT_COMPLETED");
    stripe.setStatus(id, "requires_action");
    assert.equal((await confirm(riders[2], order)).body.code, "PAYMENT_NOT_COMPLETED");

    stripe.setStatus(id, "processing");
    const processing = await confirm(riders[2], order);
    assert.equal(processing.status, 202);
    assert.equal(processing.body.data.payment.state, "processing");

    stripe.setStatus(id, "requires_payment_method", { last_payment_error: { message: "Your card has insufficient funds." } });
    const declined = await confirm(riders[2], order);
    assert.deepEqual([declined.status, declined.body.code], [402, "PAYMENT_FAILED"]);
    assert.deepEqual(declined.body.details, [{ field: "payment", message: "Your card has insufficient funds." }]);
    const failed = (await riders[2].get(`/orders/${order._id}`)).body.data;
    assert.deepEqual([failed.state, failed.payment.state, failed.payment.lastError], ["pending", "failed", "Your card has insufficient funds."]);

    stripe.setStatus(id, "succeeded", { last_payment_error: null });
    const paid = (await confirm(riders[2], order)).body.data;
    assert.deepEqual([paid.state, paid.payment.state, paid.payment.lastError], ["paid", "paid", null]);
  });

  test("un PaymentIntent cancelado o que no es de ese pedido no confirma nada", async () => {
    const departure = await newDeparture();
    const order = await newOrder(riders[0], departure);
    await intent(riders[0], order);
    const id = await intentIdOf(order);
    stripe.setStatus(id, "succeeded", { metadata: { orderId: "6710a1b2c3d4e5f6a7b8c999" } });
    assert.equal((await confirm(riders[0], order)).body.code, "PAYMENT_MISMATCH");
    stripe.setStatus(id, "canceled", { metadata: { orderId: order._id } });
    assert.equal((await confirm(riders[0], order)).body.code, "PAYMENT_CANCELLED");
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 1 });
    await riders[0].patch(`/orders/${order._id}/cancel`);
  });
});

describe("caducar y pagos tardíos", () => {
  test("al caducar se cancela el PaymentIntent en Stripe", async () => {
    const order = await newOrder(riders[1], await newDeparture());
    await intent(riders[1], order);
    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    await orderService.expirePending();
    assert.deepEqual(stripe.cancelled, [await intentIdOf(order)]);
  });

  test("pagó tarde y aún caben: se confirma igual", async () => {
    const departure = await newDeparture({ capacity: 4 });
    const order = await newOrder(riders[2], departure, 2);
    await intent(riders[2], order);
    // Caduca justo mientras paga (sin cancelar en Stripe: llegó a cobrarse)
    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    stripe.setStatus(await intentIdOf(order), "succeeded");
    await orderService.expirePending();
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });

    const response = await confirm(riders[2], order);
    assert.equal(response.status, 200, JSON.stringify(response.body));
    assert.deepEqual([response.body.data.state, response.body.data.bookings[0].state], ["paid", "confirmed"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });
  });

  test("pagó tarde y ya no caben: reembolso, una sola vez", async () => {
    const departure = await newDeparture({ capacity: 2 });
    const order = await newOrder(riders[0], departure, 2);
    await intent(riders[0], order);
    await Order.updateOne({ _id: order._id }, { expiresAt: new Date(Date.now() - 1000) });
    stripe.setStatus(await intentIdOf(order), "succeeded");
    await orderService.expirePending();
    // Otro se lleva las plazas
    await newOrder(riders[1], departure, 2);

    const [first, second] = await Promise.all([confirm(riders[0], order), confirm(riders[0], order)]);
    assert.deepEqual([first.status, first.body.code], [409, "PAYMENT_REFUNDED"]);
    assert.deepEqual([second.status, second.body.code], [409, "PAYMENT_REFUNDED"]);
    assert.equal(stripe.refundsMade.length, 1);
    const refunded = (await riders[0].get(`/orders/${order._id}`)).body.data;
    assert.deepEqual([refunded.state, refunded.payment.state, refunded.bookings[0].state], ["expired", "refunded", "expired"]);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 2 });
  });

  test("después de todo, check:integrity no encuentra nada", async () => {
    assert.deepEqual(await checkIntegrity(), []);
  });
});
