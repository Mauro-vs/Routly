import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { Order } from "../models/order.model.js";
import { checkIntegrity } from "../services/integrity.service.js";
import { orderService } from "../services/order.service.js";
import { TEST_PASSWORD, seedBasics, startApi } from "./app.js";

/*
 * Hasta la fase 4 de pagos, la colección orders la comparten la API (sus pedidos viejos) y el
 * servicio de pagos. Los de pagos llevan siempre stockState: la API no los ve ni los toca
 * (API_ORDERS en repositories/order.repository.js). FASE 4: este test se va con los pedidos de la API.
 */
let api;
let rider;
let riderId;
before(async () => {
  api = await startApi("coexistence");
  const data = await seedBasics(api);
  riderId = (await api.post("/users", { name: "Rider", email: "coexist@example.com", password: TEST_PASSWORD, roleId: data.rider._id })).body._id;
  rider = await api.loginAs("coexist@example.com");
});
after(() => api?.stop());

test("un pedido del servicio de pagos (con stockState): ni el barrido, ni mis pedidos, ni el detalle, ni check:integrity lo tocan", async () => {
  const id = new mongoose.Types.ObjectId();
  // Como lo guarda pagos: con stockState y buyer, sin total en euros
  await Order.collection.insertOne({
    _id: id,
    code: "RTL-ORD-261210-PAY01",
    userId: new mongoose.Types.ObjectId(riderId),
    buyer: { name: "Rider", email: "coexist@example.com" },
    state: "pending",
    stockState: "held",
    totalCents: 5000,
    totalItems: 1,
    currency: "EUR",
    expiresAt: new Date(Date.now() - 60 * 60 * 1000),
    lockVersion: 0,
    createdAt: new Date(),
    updatedAt: new Date(),
  });

  assert.deepEqual(await orderService.expirePending(), { expired: 0 });
  assert.equal((await Order.collection.findOne({ _id: id })).state, "pending");

  assert.deepEqual((await rider.get("/orders/mine")).body.data, []);
  assert.equal((await rider.get(`/orders/${id}`)).status, 404);
  assert.equal((await api.get(`/orders/${id}`)).status, 404);
  assert.equal((await rider.patch(`/orders/${id}/cancel`)).status, 404);
  assert.deepEqual((await checkIntegrity()).filter((problem) => problem.collection === "orders"), []);
});
