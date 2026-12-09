import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { Booking } from "../models/booking.model.js";
import { Departure } from "../models/departure.model.js";
import { Order } from "../models/order.model.js";
import { OrderItem } from "../models/orderItem.model.js";
import { Payment } from "../models/payment.model.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { checkIntegrity, fixIntegrity } from "../services/integrity.service.js";
import { buildSku } from "../utils/sku.js";
import { withTransaction } from "../utils/transaction.js";
import { DAY, fieldMessage, fromNow, seedBasics, startApi } from "./app.js";

// Pagos, fase 1: las plazas apartadas (seatsHeld), las escrituras condicionales de plazas, las
// colecciones de pedidos, pagos y reservas, y check:integrity con ellas
let api;
let data;
before(async () => {
  api = await startApi("seats");
  data = await seedBasics(api);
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
  const { seatsBooked, seatsHeld } = await Departure.findById(id).lean();
  return { seatsBooked, seatsHeld };
};

// Un pedido con una línea y su reserva, escrito con los modelos (los endpoints llegan en la fase 2)
async function newOrder(departure, { userId = data.user._id, seats = 1, orderState = "pending", paymentState = "pending", bookingState = "pending_payment" } = {}) {
  const totalCents = Math.round(departure.price * 100) * seats;
  const order = await Order.create({
    code: buildSku("ORD"),
    userId,
    state: orderState,
    total: totalCents / 100,
    totalCents,
    totalItems: seats,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
  const payment = await Payment.create({ orderId: order._id, userId, state: paymentState, amountCents: totalCents });
  const booking = await Booking.create({
    code: buildSku("BKG"),
    userId,
    orderId: order._id,
    paymentId: payment._id,
    departureId: departure._id,
    experienceId: departure.experienceId,
    seats,
    unitPrice: departure.price,
    totalPrice: totalCents / 100,
    state: bookingState,
  });
  return { order, payment, booking };
}

describe("seatsHeld en las salidas", () => {
  test("no se acepta en el body, ni al crear ni al editar", async () => {
    const body = {
      experienceId: data.experience._id,
      startAt: fromNow(30 * DAY),
      endAt: fromNow(30 * DAY + 60 * 60 * 1000),
      capacity: 4,
      price: 10,
      seatsHeld: 2,
    };
    assert.equal(fieldMessage(await api.post("/departures", body), "seatsHeld"), "seatsHeld is not allowed");
    const departure = await newDeparture();
    assert.equal(fieldMessage(await api.patch(`/departures/${departure._id}`, { seatsHeld: 2 }), "seatsHeld"), "seatsHeld cannot be changed");
  });

  test("las apartadas cuentan como ocupadas: seatsLeft, isFull y ?full=", async () => {
    const departure = await newDeparture({ capacity: 6 });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 2, seatsHeld: 4 });

    const panel = (await api.get(`/departures/${departure._id}`)).body;
    assert.deepEqual([panel.seatsBooked, panel.seatsHeld, panel.seatsLeft, panel.isFull], [2, 4, 0, true]);
    const full = (await api.get(`/departures?full=true&experienceId=${data.experience._id}`)).body.map((d) => d._id);
    assert.ok(full.includes(departure._id));

    // En la tienda las apartadas no salen: ya están descontadas de seatsLeft
    const shop = (await api.anonymous.get(`/shop/experiences/${data.experience.slug}/departures`)).body.data;
    const listed = shop.find((d) => d._id === departure._id);
    assert.equal(listed.seatsHeld, undefined);
    assert.deepEqual([listed.seatsLeft, listed.isFull], [0, true]);
  });

  test("la capacidad no baja de las reservadas más las apartadas", async () => {
    const departure = await newDeparture({ capacity: 6 });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 2, seatsHeld: 2 });
    assert.equal((await api.patch(`/departures/${departure._id}`, { capacity: 3 })).status, 409);
    assert.equal((await api.patch(`/departures/${departure._id}`, { capacity: 4 })).status, 200);
  });
});

describe("escrituras condicionales de plazas", () => {
  test("hold aparta solo si caben, también con 20 pedidos a la vez", async () => {
    const departure = await newDeparture({ capacity: 5 });
    const results = await Promise.all(
      Array.from({ length: 20 }, () => withTransaction((session) => departureRepository.hold(departure._id, 1, { session })))
    );
    assert.equal(results.filter(Boolean).length, 5);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 5 });
    assert.equal(await departureRepository.hold(departure._id, 1), false);
  });

  test("hold cuenta las reservadas y no aparta en salidas que no se pueden reservar", async () => {
    const departure = await newDeparture({ capacity: 4 });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 3 });
    assert.equal(await departureRepository.hold(departure._id, 2), false);
    assert.equal(await departureRepository.hold(departure._id, 1), true);

    const cancelled = await newDeparture();
    await api.patch(`/departures/${cancelled._id}`, { state: "cancelled" });
    const inactive = await newDeparture();
    await api.patch(`/departures/${inactive._id}/active`, { isActive: false });
    const deleted = await newDeparture();
    await api.patch(`/departures/${deleted._id}/delete`);
    for (const { _id } of [cancelled, inactive, deleted]) assert.equal(await departureRepository.hold(_id, 1), false);
    const started = await newDeparture();
    assert.equal(await departureRepository.hold(started._id, 1, { now: new Date(started.startAt) }), false);
  });

  test("book pasa de apartadas a reservadas, release las devuelve; nunca dejan negativos", async () => {
    const departure = await newDeparture({ capacity: 6 });
    await departureRepository.hold(departure._id, 3);
    assert.equal(await departureRepository.book(departure._id, 2), true);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 1 });
    assert.equal(await departureRepository.book(departure._id, 2), false);
    assert.equal(await departureRepository.release(departure._id, 2), false);
    assert.equal(await departureRepository.release(departure._id, 1), true);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 0 });
  });

  test("bookLate reserva directamente si todavía caben", async () => {
    const departure = await newDeparture({ capacity: 3 });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 1, seatsHeld: 1 });
    assert.equal(await departureRepository.bookLate(departure._id, 2), false);
    assert.equal(await departureRepository.bookLate(departure._id, 1), true);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 1 });
  });

  test("dentro de una transacción que falla, no queda nada apartado", async () => {
    const departure = await newDeparture({ capacity: 2 });
    await assert.rejects(
      withTransaction(async (session) => {
        assert.equal(await departureRepository.hold(departure._id, 2, { session }), true);
        throw new Error("falla después de apartar");
      }),
      /falla después de apartar/
    );
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 0, seatsHeld: 0 });
  });
});

describe("pedidos, pagos y reservas", () => {
  test("una reserva activa por usuario y salida; una caducada no cuenta", async () => {
    const departure = await newDeparture();
    const { booking } = await newOrder(departure);
    await assert.rejects(newOrder(departure), (error) => error.code === 11000);
    await Booking.updateOne({ _id: booking._id }, { state: "expired" });
    await Order.updateOne({ _id: booking.orderId }, { state: "expired" });
    await Payment.updateOne({ orderId: booking.orderId }, { state: "cancelled" });
    const again = await newOrder(departure);
    assert.equal(again.booking.state, "pending_payment");
  });

  test("un pago por pedido y un PaymentIntent no se repite", async () => {
    const departure = await newDeparture();
    const { order, payment } = await newOrder(departure);
    await assert.rejects(Payment.create({ orderId: order._id, userId: data.user._id, amountCents: 100 }), (error) => error.code === 11000);
    await Payment.updateOne({ _id: payment._id }, { stripePaymentIntentId: "pi_test_1" });
    const other = await newOrder(await newDeparture());
    await assert.rejects(Payment.updateOne({ _id: other.payment._id }, { stripePaymentIntentId: "pi_test_1" }), (error) => error.code === 11000);
  });

  test("los importes y las líneas no se pueden cambiar después", async () => {
    const departure = await newDeparture();
    const { order } = await newOrder(departure);
    await Order.updateOne({ _id: order._id }, { totalCents: 1 });
    assert.equal((await Order.findById(order._id).lean()).totalCents, order.totalCents);
    const item = await OrderItem.create({
      orderId: order._id, departureId: departure._id, experienceId: departure.experienceId, seats: 1, unitPrice: 50, subtotal: 50,
      experienceTitle: "X", experienceSlug: "x", departureSku: departure.sku, startAt: departure.startAt, endAt: departure.endAt,
    });
    await OrderItem.updateOne({ _id: item._id }, { seats: 5 });
    assert.equal((await OrderItem.findById(item._id).lean()).seats, 1);
    // Limpieza: check:integrity de abajo espera la base de datos coherente
    await Promise.all([Order, Payment, Booking, OrderItem].map((Model) => Model.deleteMany({})));
    await Departure.updateMany({}, { seatsBooked: 0, seatsHeld: 0 }).setOptions({ withDeleted: true });
  });
});

describe("check:integrity", () => {
  test("las plazas de cada salida cuadran con sus reservas, y si no, se recalculan", async () => {
    assert.deepEqual(await checkIntegrity(), []);
    const departure = await newDeparture({ capacity: 8 });
    // Una pagada de 2 plazas y una sin pagar de 1, con las plazas bien puestas
    await newOrder(departure, { seats: 2, orderState: "paid", paymentState: "paid", bookingState: "confirmed" });
    const second = await api.post("/users", { name: "Otro", email: "otro-seats@example.com", password: "clave1234", roleId: data.rider._id });
    await newOrder(departure, { userId: second.body._id, seats: 1 });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 2, seatsHeld: 1 });
    assert.deepEqual(await checkIntegrity(), []);

    // Escritas a mano: no cuadran
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 5, seatsHeld: 0 });
    const problems = await checkIntegrity();
    assert.deepEqual(problems.map(({ collection, detail }) => `${collection}: ${detail}`), [
      "departures: seats are 5 booked and 0 held but its bookings give 2 and 1",
    ]);
    await fixIntegrity(problems);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 1 });
    assert.deepEqual(await checkIntegrity(), []);
  });

  test("un pedido con el pago o las reservas en otro estado se informa (lo decide una persona)", async () => {
    const departure = await newDeparture();
    const { order } = await newOrder(departure, { orderState: "paid", paymentState: "pending", bookingState: "confirmed" });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 1 });
    const problems = await checkIntegrity();
    assert.deepEqual(problems.map(({ collection, id, detail, fix }) => [collection, id, detail, fix]), [
      ["orders", String(order._id), "paid order has a pending payment", null],
    ]);
  });
});
