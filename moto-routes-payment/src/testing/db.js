import mongoose from "mongoose";
import { assertReplicaSet } from "../config/db.js";
import { AccessLog } from "../models/accessLog.model.js";
import { CheckoutRequest } from "../models/checkoutRequest.model.js";
import { HolderLock } from "../models/holderLock.model.js";
import { Order } from "../models/order.model.js";
import { OrderItem } from "../models/orderItem.model.js";
import { Payment } from "../models/payment.model.js";
import { StripeEvent } from "../models/stripeEvent.model.js";
import { Ticket } from "../models/ticket.model.js";
import { createFakeStockClient } from "./fakeStockClient.js";
import { createFakeStripe } from "./fakeStripe.js";
import { signSessionToken, startApp } from "./helpers.js";

/*
 * Los tests con MongoDB de verdad (los pedidos van en transacciones): una base de datos temporal por
 * archivo y proceso en el MongoDB local (MONGODB_TEST_URI, por defecto localhost:27017 como replica
 * set rs0), que se borra al terminar. La API es testing/fakeStockClient.js, Stripe es
 * testing/fakeStripe.js y la sesión, en memoria.
 *
 *   const t = await startDbApp("checkout");
 *   after(() => t.stop());
 *   const rider = await t.user();            // { id, name, email, token, request(path, init) }
 *   t.stock.fillCart(rider.id);
 *   await rider.post("/payments/checkout", { expectedTotal: 223.5 }, { "idempotency-key": randomUUID() });
 */
export const OWN_MODELS = [Order, OrderItem, Payment, Ticket, CheckoutRequest, StripeEvent, HolderLock, AccessLog];
// El secreto de los webhooks de los tests (los firma testing/fakeStripe.js signWebhook)
export const TEST_WEBHOOK_SECRET = "whsec_routly_payment_tests";

export async function startDbApp(name, { env } = {}) {
  const uri = process.env.MONGODB_TEST_URI ?? "mongodb://localhost:27017/?replicaSet=rs0";
  const dbName = `routly_payment_test_${name}_${process.pid}`;
  try {
    await mongoose.connect(uri, { dbName, serverSelectionTimeoutMS: 3000 });
  } catch (error) {
    throw new Error(`Los tests necesitan MongoDB en ${uri}, como replica set (${error.message})`);
  }
  try {
    await assertReplicaSet();
    await mongoose.connection.dropDatabase();
    // Las colecciones y sus índices antes de la primera transacción
    await Promise.all(OWN_MODELS.map((model) => model.createCollection().then(() => model.syncIndexes())));
  } catch (error) {
    await mongoose.disconnect();
    throw error;
  }

  const stock = createFakeStockClient();
  const stripe = createFakeStripe();
  const app = await startApp({ env: { STRIPE_WEBHOOK_SECRET: TEST_WEBHOOK_SECRET, ...env }, stockClient: stock, stripe });

  // Un usuario con su sesión y un cliente que manda su token
  async function user({ role = "rider", name = "Marta Ruiz" } = {}) {
    const id = app.memory.seed.user({ role, name });
    const { email } = await app.memory.sessions.findUser(id);
    const token = await signSessionToken(id, { role });
    const send = async (method, path, body, headers = {}) => {
      const response = await app.request(path, {
        method,
        headers: { authorization: `Bearer ${token}`, ...(body !== undefined && { "content-type": "application/json" }), ...headers },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      return response;
    };
    return {
      id,
      name,
      email,
      token,
      get: (path, headers) => send("GET", path, undefined, headers),
      post: (path, body, headers) => send("POST", path, body, headers),
      patch: (path, body, headers) => send("PATCH", path, body, headers),
      delete: (path, headers) => send("DELETE", path, undefined, headers),
    };
  }

  return {
    app,
    stock,
    stripe,
    user,
    async stop() {
      await app.close();
      await mongoose.connection.dropDatabase();
      await mongoose.disconnect();
    },
  };
}
