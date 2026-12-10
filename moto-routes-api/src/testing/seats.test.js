import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import mongoose from "mongoose";
import { Departure } from "../models/departure.model.js";
import { SeatReservation } from "../models/seatReservation.model.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { checkIntegrity, fixIntegrity } from "../services/integrity.service.js";
import { withTransaction } from "../utils/transaction.js";
import { DAY, fieldMessage, fromNow, seedBasics, startApi } from "./app.js";

// Las plazas apartadas (seatsHeld), las escrituras condicionales de plazas y check:integrity con las
// reservas de plazas de los pedidos (seat_reservations; los pedidos son del servicio de pagos)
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

// Las plazas de un pedido de pagos (una línea), escritas con el modelo
async function newReservation(departure, { userId = data.user._id, seats = 1, state = "held", releasedSeats = 0 } = {}) {
  const unitPriceCents = Math.round(departure.price * 100);
  return SeatReservation.create({
    orderId: new mongoose.Types.ObjectId(),
    userId,
    state,
    lines: [{
      departureId: departure._id, experienceId: departure.experienceId, hostUserId: data.user._id, seats, releasedSeats, unitPriceCents,
      subtotalCents: unitPriceCents * seats, experienceTitle: "X", experienceSlug: "x", departureSku: departure.sku, startAt: departure.startAt, endAt: departure.endAt,
    }],
    totalCents: unitPriceCents * seats,
    totalItems: seats,
    expiresAt: new Date(Date.now() + 15 * 60 * 1000),
  });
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

describe("check:integrity", () => {
  test("las plazas de cada salida cuadran con sus reservas de plazas, y si no, se recalculan", async () => {
    // Las pruebas de arriba movieron plazas a mano, sin reservas: se empieza de cero
    await Departure.updateMany({}, { seatsBooked: 0, seatsHeld: 0 }).setOptions({ withDeleted: true });
    assert.deepEqual(await checkIntegrity(), []);
    const departure = await newDeparture({ capacity: 8 });
    // Una pagada de 3 plazas con 1 ya reembolsada, y una sin pagar de 1, con las plazas bien puestas
    await newReservation(departure, { seats: 3, state: "partially_released", releasedSeats: 1 });
    await newReservation(departure, { seats: 1 });
    // Una soltada no cuenta
    await newReservation(departure, { seats: 4, state: "released" });
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 2, seatsHeld: 1 });
    assert.deepEqual(await checkIntegrity(), []);

    // Escritas a mano: no cuadran
    await Departure.updateOne({ _id: departure._id }, { seatsBooked: 5, seatsHeld: 0 });
    const problems = await checkIntegrity();
    assert.deepEqual(problems.map(({ collection, detail }) => `${collection}: ${detail}`), [
      "departures: seats are 5 booked and 0 held but its seat reservations give 2 and 1",
    ]);
    await fixIntegrity(problems);
    assert.deepEqual(await seatsOf(departure._id), { seatsBooked: 2, seatsHeld: 1 });
    assert.deepEqual(await checkIntegrity(), []);
  });
});
