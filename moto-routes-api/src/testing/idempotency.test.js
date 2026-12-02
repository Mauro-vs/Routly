import assert from "node:assert/strict";
import { createHash, randomUUID } from "node:crypto";
import { after, before, describe, test } from "node:test";
import { CartItem } from "../models/cartItem.model.js";
import { IdempotencyKey } from "../models/idempotencyKey.model.js";
import { DAY, TEST_PASSWORD, fromNow, seedBasics, startApi } from "./app.js";

// La Idempotency-Key de POST /api/cart/items (middlewares/idempotency.js): la misma petición
// repetida suma plazas una sola vez y devuelve la misma respuesta
let api;
let data;
before(async () => {
  api = await startApi("idempotency");
  data = await seedBasics(api);
});
after(() => api?.stop());

let riders = 0;
async function newRider() {
  riders++;
  await api.post("/users", { name: `Rider Clave ${riders}`, email: `clave${riders}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id });
  const rider = await api.loginAs(`clave${riders}@example.com`);
  rider.userId = (await rider.get("/profile/me")).body._id;
  return rider;
}

let departures = 0;
async function newDeparture({ capacity = 6 } = {}) {
  departures++;
  const start = 12 * DAY + departures * 60 * 60 * 1000;
  const response = await api.post("/departures", {
    experienceId: data.experience._id,
    startAt: fromNow(start),
    endAt: fromNow(start + 4 * 60 * 60 * 1000),
    capacity,
    price: 90,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  return response.body;
}

const add = (rider, departure, quantity, key) =>
  rider.post("/cart/items", { departureId: departure._id, quantity }, key ? { "Idempotency-Key": key } : {});

const seatsIn = async (departure) => (await CartItem.findOne({ departureId: departure._id }).lean())?.quantity ?? 0;

describe("Idempotency-Key en POST /api/cart/items", () => {
  test("la misma clave dos veces: suma una sola vez y la segunda respuesta es la misma, con Idempotent-Replayed", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    const key = randomUUID();
    const first = await add(rider, departure, 2, key);
    const second = await add(rider, departure, 2, key);
    assert.equal(first.status, 201);
    assert.equal(second.status, 201);
    assert.equal(first.headers.get("idempotent-replayed"), null);
    assert.equal(second.headers.get("idempotent-replayed"), "true");
    assert.deepEqual(second.body, first.body);
    assert.equal(await seatsIn(departure), 2);
  });

  test("sin clave, cada POST suma (como siempre); con claves distintas, también", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    await add(rider, departure, 1);
    await add(rider, departure, 1);
    await add(rider, departure, 1, randomUUID());
    await add(rider, departure, 1, randomUUID());
    assert.equal(await seatsIn(departure), 4);
  });

  test("la misma clave con otro body: 422 IDEMPOTENCY_KEY_REUSED", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    const key = randomUUID();
    assert.equal((await add(rider, departure, 1, key)).status, 201);
    const other = await add(rider, departure, 3, key);
    assert.equal(other.status, 422);
    assert.equal(other.body.code, "IDEMPOTENCY_KEY_REUSED");
    assert.equal(await seatsIn(departure), 1);
  });

  test("la misma clave en peticiones a la vez: una sola suma, nunca dos", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    const key = randomUUID();
    const responses = await Promise.all(Array.from({ length: 5 }, () => add(rider, departure, 2, key)));
    for (const response of responses) {
      const ok = response.status === 201 || (response.status === 409 && response.body.code === "IDEMPOTENCY_IN_PROGRESS");
      assert.ok(ok, `${response.status} ${JSON.stringify(response.body)}`);
      if (response.status === 409) assert.equal(response.headers.get("retry-after"), "1");
    }
    assert.ok(responses.some((response) => response.status === 201));
    assert.equal(await seatsIn(departure), 2);
  });

  test("la misma clave de otro usuario es otra clave: no ve la respuesta del primero", async () => {
    const [a, b] = [await newRider(), await newRider()];
    const departure = await newDeparture();
    const key = randomUUID();
    assert.equal((await add(a, departure, 1, key)).status, 201);
    const other = await add(b, departure, 1, key);
    assert.equal(other.status, 201);
    assert.equal(other.headers.get("idempotent-replayed"), null);
    assert.equal(await CartItem.countDocuments({ departureId: departure._id }), 2);
  });

  test("una petición que falla suelta la clave: con plazas suficientes, la misma clave funciona", async () => {
    const rider = await newRider();
    const departure = await newDeparture({ capacity: 2 });
    assert.equal((await add(rider, departure, 2, randomUUID())).status, 201);
    // Otra clave con 1 plaza más no cabe: NOT_ENOUGH_SEATS, y su clave queda libre
    const key2 = randomUUID();
    const tooMany = await add(rider, departure, 1, key2);
    assert.equal(tooMany.status, 409);
    assert.equal(tooMany.body.code, "NOT_ENOUGH_SEATS");
    assert.equal(await IdempotencyKey.countDocuments({ key: key2 }), 0);
    // Se quita la línea y la misma clave ya entra
    const line = (await rider.get("/cart")).body.data.items[0];
    await rider.delete(`/cart/items/${line._id}`);
    const retried = await add(rider, departure, 1, key2);
    assert.equal(retried.status, 201);
    assert.equal(retried.headers.get("idempotent-replayed"), null);
  });

  test("una clave processing cuya petición murió se puede retomar; si sigue viva, 409", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    const key = randomUUID();
    const body = { departureId: departure._id, quantity: 1 };
    // Como si otra petición la hubiera reservado: primero viva, luego caducada
    const record = await IdempotencyKey.create({
      key,
      userId: rider.userId,
      method: "POST",
      path: "/api/cart/items",
      requestHash: createHash("sha256").update(JSON.stringify(body)).digest("hex"),
      lockedUntil: new Date(Date.now() + 60_000),
      expiresAt: new Date(Date.now() + DAY),
    });
    const busy = await add(rider, departure, 1, key);
    assert.equal(busy.status, 409);
    assert.equal(busy.body.code, "IDEMPOTENCY_IN_PROGRESS");

    await IdempotencyKey.updateOne({ _id: record._id }, { lockedUntil: new Date(Date.now() - 1000) });
    const taken = await add(rider, departure, 1, key);
    assert.equal(taken.status, 201);
    assert.equal((await IdempotencyKey.findById(record._id).lean()).state, "completed");
  });

  test("una clave que no es un UUID v4: 400 en Idempotency-Key", async () => {
    const rider = await newRider();
    const departure = await newDeparture();
    const response = await add(rider, departure, 1, "doble-clic");
    assert.equal(response.status, 400);
    assert.equal(response.body.details[0].field, "Idempotency-Key");
    assert.equal(await seatsIn(departure), 0);
  });

  test("existen el índice único por usuario y clave y el TTL de 24 h", async () => {
    const indexes = await IdempotencyKey.collection.indexes();
    assert.ok(indexes.some((index) => index.unique && JSON.stringify(index.key) === JSON.stringify({ userId: 1, key: 1 })));
    assert.ok(indexes.some((index) => index.expireAfterSeconds === 0 && JSON.stringify(index.key) === JSON.stringify({ expiresAt: 1 })));
  });
});
