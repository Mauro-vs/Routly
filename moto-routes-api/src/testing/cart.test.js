import assert from "node:assert/strict";
import { after, before, describe, test } from "node:test";
import { CART_LIMITS, Cart } from "../models/cart.model.js";
import { CartItem } from "../models/cartItem.model.js";
import { Departure } from "../models/departure.model.js";
import { cartService } from "../services/cart.service.js";
import { DAY, TEST_PASSWORD, fieldMessage, fromNow, seedBasics, startApi } from "./app.js";

// El carrito: solo con sesión, uno por usuario, con el precio y las plazas libres de cada salida
let api;
let data;
let riders;
before(async () => {
  api = await startApi("cart");
  data = await seedBasics(api);
  riders = [];
  for (let i = 1; i <= 10; i++) {
    await api.post("/users", { name: `Rider ${i}`, email: `cart${i}@example.com`, password: TEST_PASSWORD, roleId: data.rider._id });
    riders.push(await api.loginAs(`cart${i}@example.com`));
  }
});
after(() => api?.stop());

// Una salida nueva de la experiencia de seedBasics, cada una a otra hora
let count = 0;
async function newDeparture({ capacity = 6, price = 120, seatsBooked = 0 } = {}) {
  count++;
  const start = 10 * DAY + count * 60 * 60 * 1000;
  const response = await api.post("/departures", {
    experienceId: data.experience._id,
    startAt: fromNow(start),
    endAt: fromNow(start + 4 * 60 * 60 * 1000),
    capacity,
    price,
  });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  // Las plazas reservadas solo las cambiarán las reservas: aquí, directamente en la base de datos
  if (seatsBooked) await Departure.updateOne({ _id: response.body._id }, { seatsBooked });
  return response.body;
}

const add = (rider, departure, quantity) =>
  rider.post("/cart/items", { departureId: departure._id, ...(quantity !== undefined && { quantity }) });

describe("sin sesión", () => {
  test("los cinco endpoints son un 401", async () => {
    const id = "6710a1b2c3d4e5f6a7b8c997";
    const responses = await Promise.all([
      api.anonymous.get("/cart"),
      api.anonymous.delete("/cart"),
      api.anonymous.post("/cart/items", { departureId: data.departure._id }),
      api.anonymous.patch(`/cart/items/${id}`, { quantity: 2 }),
      api.anonymous.delete(`/cart/items/${id}`),
    ]);
    assert.deepEqual(responses.map((response) => response.status), [401, 401, 401, 401, 401]);
  });
});

describe("leer y añadir", () => {
  test("sin carrito, GET devuelve uno vacío y no crea nada", async () => {
    const rider = riders[0];
    const { status, body } = await rider.get("/cart");
    assert.equal(status, 200);
    assert.deepEqual(body.data, { _id: null, items: [], totalItems: 0, total: 0, currency: "EUR", updatedAt: null });
    assert.equal(await Cart.countDocuments(), 0);
  });

  test("añadir crea el carrito y la línea con el precio de la salida, su experiencia y los totales", async () => {
    const rider = riders[1];
    const departure = await newDeparture({ price: 89.9 });
    const { status, body } = await add(rider, departure, 2);

    assert.equal(status, 201, JSON.stringify(body));
    const cart = body.data;
    assert.equal(cart.items.length, 1);
    const [item] = cart.items;
    assert.equal(item.departureId, departure._id);
    assert.equal(item.experienceId, data.experience._id);
    assert.equal(item.quantity, 2);
    assert.equal(item.price, 89.9);
    assert.equal(item.subtotal, 179.8);
    assert.equal(item.stock, 6);
    assert.equal(item.status, "ok");
    assert.equal(item.previousPrice, undefined);
    assert.equal(item.departure.slug, departure.slug);
    assert.equal(item.departure.sku, departure.sku);
    assert.equal(item.experience.title, data.experience.title);
    assert.equal(item.experience.hostName, data.host.name);
    assert.equal(cart.totalItems, 2);
    assert.equal(cart.total, 179.8);

    // Lo mismo al leerlo, y guardado en las dos colecciones
    assert.deepEqual((await rider.get("/cart")).body.data.items, cart.items);
    const saved = await Cart.findById(cart._id).lean();
    assert.equal(saved.total, 179.8);
    assert.equal(await CartItem.countDocuments({ cartId: cart._id }), 1);
  });

  test("sin quantity es una plaza; la misma salida otra vez suma plazas en la misma línea", async () => {
    const rider = riders[2];
    const departure = await newDeparture();
    assert.equal((await add(rider, departure)).body.data.items[0].quantity, 1);
    const { body } = await add(rider, departure, 2);
    assert.equal(body.data.items.length, 1);
    assert.equal(body.data.items[0].quantity, 3);
    assert.equal(body.data.totalItems, 3);
  });

  test("validaciones: price o totales en el body, quantity fuera de rango o no entera, id malo", async () => {
    const rider = riders[3];
    const departure = await newDeparture();
    const cases = [
      [{ departureId: departure._id, price: 1 }, "price"],
      [{ departureId: departure._id, total: 0 }, "total"],
      [{ departureId: departure._id, quantity: 0 }, "quantity"],
      [{ departureId: departure._id, quantity: 1.5 }, "quantity"],
      [{ departureId: departure._id, quantity: CART_LIMITS.quantityMax + 1 }, "quantity"],
      [{ departureId: "no-es-un-id" }, "departureId"],
    ];
    for (const [body, field] of cases) {
      const response = await rider.post("/cart/items", body);
      assert.equal(response.status, 400, `${JSON.stringify(body)} → ${response.status}`);
      assert.ok(fieldMessage(response, field), `${field}: ${JSON.stringify(response.body)}`);
    }
  });

  test("la suma tampoco pasa del tope de plazas por salida", async () => {
    const rider = riders[3];
    const departure = await newDeparture({ capacity: 10 });
    assert.equal((await add(rider, departure, CART_LIMITS.quantityMax)).status, 201);
    const response = await add(rider, departure, 1);
    assert.equal(response.status, 400);
    assert.ok(fieldMessage(response, "quantity"));
  });
});

describe("stock y disponibilidad", () => {
  test("NOT_ENOUGH_SEATS al añadir, al sumar y al cambiar la cantidad, con las plazas libres", async () => {
    const rider = riders[4];
    const departure = await newDeparture({ capacity: 6, seatsBooked: 4 });

    const tooMany = await add(rider, departure, 3);
    assert.equal(tooMany.status, 409);
    assert.equal(tooMany.body.code, "NOT_ENOUGH_SEATS");
    assert.equal(fieldMessage(tooMany, "quantity"), "only 2 seats left");
    // Falla antes de crear nada
    assert.equal(await Cart.countDocuments({ userId: (await rider.get("/profile/me")).body._id }), 0);

    const ok = await add(rider, departure, 2);
    assert.equal(ok.status, 201);
    assert.equal(ok.body.data.items[0].stock, 2);
    assert.equal((await add(rider, departure, 1)).body.code, "NOT_ENOUGH_SEATS");

    const itemId = ok.body.data.items[0]._id;
    const patch = await rider.patch(`/cart/items/${itemId}`, { quantity: 3 });
    assert.equal(patch.status, 409);
    assert.equal(patch.body.code, "NOT_ENOUGH_SEATS");
    assert.equal((await rider.patch(`/cart/items/${itemId}`, { quantity: 1 })).body.data.items[0].quantity, 1);
  });

  test("DEPARTURE_NOT_AVAILABLE: cancelada, pasada o de una experiencia inactiva; DEPARTURE_NOT_FOUND si no existe", async () => {
    const rider = riders[5];

    const cancelled = await newDeparture();
    assert.equal((await api.patch(`/departures/${cancelled._id}`, { state: "cancelled" })).status, 200);
    const past = await newDeparture();
    await Departure.updateOne({ _id: past._id }, { startAt: new Date(Date.now() - DAY), endAt: new Date(Date.now() - DAY / 2) });
    const inactive = await newDeparture();
    await api.patch(`/departures/${inactive._id}/active`, { isActive: false });

    for (const departure of [cancelled, past, inactive]) {
      const response = await add(rider, departure, 1);
      assert.equal(response.status, 409, departure.slug);
      assert.equal(response.body.code, "DEPARTURE_NOT_AVAILABLE");
    }

    const missing = await rider.post("/cart/items", { departureId: "6710a1b2c3d4e5f6a7b8c999" });
    assert.equal(missing.status, 404);
    assert.equal(missing.body.code, "DEPARTURE_NOT_FOUND");

    const deleted = await newDeparture();
    await api.patch(`/departures/${deleted._id}/delete`);
    assert.equal((await add(rider, deleted, 1)).body.code, "DEPARTURE_NOT_FOUND");
  });

  test(`CART_FULL: como mucho ${CART_LIMITS.itemsMax} salidas distintas`, async () => {
    const rider = riders[6];
    for (let i = 0; i < CART_LIMITS.itemsMax; i++) {
      assert.equal((await add(rider, await newDeparture())).status, 201);
    }
    const full = await add(rider, await newDeparture());
    assert.equal(full.status, 409);
    assert.equal(full.body.code, "CART_FULL");
    // Sumar plazas a una que ya está sí se puede
    const first = (await rider.get("/cart")).body.data.items[0];
    assert.equal((await rider.post("/cart/items", { departureId: first.departureId })).status, 201);
    await rider.delete("/cart");
  });
});

describe("recalcular", () => {
  test("un precio nuevo se avisa una vez con previousPrice y se queda en la línea", async () => {
    const rider = riders[7];
    const departure = await newDeparture({ price: 79 });
    await add(rider, departure, 2);
    await api.patch(`/departures/${departure._id}`, { price: 89 });

    const first = (await rider.get("/cart")).body.data;
    assert.equal(first.items[0].status, "price_changed");
    assert.equal(first.items[0].price, 89);
    assert.equal(first.items[0].previousPrice, 79);
    assert.equal(first.total, 178);

    const second = (await rider.get("/cart")).body.data;
    assert.equal(second.items[0].status, "ok");
    assert.equal(second.items[0].previousPrice, undefined);
    assert.equal(second.total, 178);
  });

  test("una salida que se cancela o se llena se marca, no se borra y deja de contar", async () => {
    const rider = riders[8];
    const [a, b, c] = [await newDeparture({ price: 50 }), await newDeparture({ price: 30 }), await newDeparture({ price: 20 })];
    await add(rider, a, 2);
    await add(rider, b, 3);
    await add(rider, c, 1);
    assert.equal((await rider.get("/cart")).body.data.total, 210);

    await api.patch(`/departures/${a._id}`, { state: "cancelled" });
    await Departure.updateOne({ _id: b._id }, { seatsBooked: 4 });

    const cart = (await rider.get("/cart")).body.data;
    const byDeparture = Object.fromEntries(cart.items.map((item) => [item.departureId, item]));
    assert.equal(cart.items.length, 3);
    assert.equal(byDeparture[a._id].status, "unavailable");
    assert.equal(byDeparture[b._id].status, "not_enough_seats");
    assert.equal(byDeparture[b._id].stock, 2);
    assert.equal(byDeparture[c._id].status, "ok");
    assert.equal(cart.totalItems, 1);
    assert.equal(cart.total, 20);

    // Bajar las plazas lo arregla
    const fixed = (await rider.patch(`/cart/items/${byDeparture[b._id]._id}`, { quantity: 2 })).body.data;
    assert.equal(fixed.total, 80);
    // Una línea no disponible no se puede cambiar, solo quitar
    const unavailable = await rider.patch(`/cart/items/${byDeparture[a._id]._id}`, { quantity: 1 });
    assert.equal(unavailable.body.code, "DEPARTURE_NOT_AVAILABLE");
    assert.equal((await rider.delete(`/cart/items/${byDeparture[a._id]._id}`)).body.data.items.length, 2);
  });

  test("una salida eliminada después sigue en el carrito como no disponible", async () => {
    const rider = riders[8];
    await rider.delete("/cart");
    const departure = await newDeparture();
    await add(rider, departure, 1);
    await api.patch(`/departures/${departure._id}/delete`);
    const [item] = (await rider.get("/cart")).body.data.items;
    assert.equal(item.status, "unavailable");
    assert.equal(item.departure, null);
  });
});

describe("cálculos", () => {
  test("totals y totalItems solo suman lo que cuenta, sin errores de coma flotante", () => {
    const items = [
      { price: 0.1, quantity: 3, status: "ok" },
      { price: 0.2, quantity: 1, status: "price_changed" },
      { price: 99, quantity: 2, status: "unavailable" },
      { price: 50, quantity: 5, status: "not_enough_seats" },
    ];
    assert.equal(cartService.totals(items), 0.5);
    assert.equal(cartService.totalItems(items), 4);
  });

  test("available y stock", () => {
    const now = new Date();
    const future = new Date(Date.now() + DAY);
    const departure = { capacity: 6, seatsBooked: 4, state: "scheduled", startAt: future };
    assert.equal(cartService.stock(departure), 2);
    assert.deepEqual(cartService.available(departure, 2, { visible: true, now }), { ok: true, reason: null, stock: 2 });
    assert.equal(cartService.available(departure, 3, { visible: true, now }).reason, "NOT_ENOUGH_SEATS");
    assert.equal(cartService.available(departure, 1, { visible: false, now }).reason, "DEPARTURE_NOT_AVAILABLE");
    assert.equal(cartService.available({ ...departure, state: "cancelled" }, 1, { visible: true, now }).reason, "DEPARTURE_NOT_AVAILABLE");
    assert.equal(cartService.available(null, 1, { visible: true, now }).reason, "DEPARTURE_NOT_FOUND");
  });
});

describe("de quién es", () => {
  test("la línea de otro usuario es un 404 CART_ITEM_NOT_FOUND al cambiarla o quitarla", async () => {
    const [owner, other] = [riders[9], riders[0]];
    const { body } = await add(owner, await newDeparture(), 1);
    const itemId = body.data.items[0]._id;

    for (const response of [await other.patch(`/cart/items/${itemId}`, { quantity: 2 }), await other.delete(`/cart/items/${itemId}`)]) {
      assert.equal(response.status, 404);
      assert.equal(response.body.code, "CART_ITEM_NOT_FOUND");
    }
    assert.equal((await owner.get("/cart")).body.data.items.length, 1);
  });

  test("vaciar quita todas las líneas y deja el carrito vacío", async () => {
    const rider = riders[9];
    await add(rider, await newDeparture(), 1);
    const { status, body } = await rider.delete("/cart");
    assert.equal(status, 200);
    assert.deepEqual(body.data.items, []);
    assert.equal(body.data.total, 0);
    assert.ok(body.data._id);
  });

  test("dos POST a la vez del mismo usuario no crean dos carritos", async () => {
    await api.post("/users", { name: "Rider Prisa", email: "prisa@example.com", password: TEST_PASSWORD, roleId: data.rider._id });
    const rider = await api.loginAs("prisa@example.com");
    const [a, b] = [await newDeparture(), await newDeparture()];
    const responses = await Promise.all([add(rider, a, 1), add(rider, b, 1)]);
    assert.deepEqual(responses.map((response) => response.status), [201, 201]);
    const userId = (await rider.get("/profile/me")).body._id;
    assert.equal(await Cart.countDocuments({ userId, status: "active" }), 1);
    assert.equal((await rider.get("/cart")).body.data.items.length, 2);
  });
});
