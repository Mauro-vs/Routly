import "dotenv/config";
import mongoose from "mongoose";
import { createStockClient } from "./clients/stockClient.js";
import { createStripeClient } from "./clients/stripe.js";
import { connectDB } from "./config/db.js";
import { loadConfig } from "./config/env.js";
import { createOrderService } from "./services/order.service.js";
import { createPaymentService } from "./services/payment.service.js";

/*
 * npm run reconcile: la reconciliación con Stripe a mano (lo mismo que POST
 * /payments/admin/reconcile). Busca los cobros succeeded de las últimas RECONCILE_HOURS horas cuyo
 * pedido no está pagado (se perdió el webhook y nadie llamó a /confirm) y los paga, o los
 * reembolsa si ya no caben. Se puede repetir: lo ya pagado se salta. Necesita la API en marcha.
 */
let code = 0;
try {
  const config = loadConfig();
  const stripe = createStripeClient(config.stripe.secretKey);
  if (!stripe) throw new Error("STRIPE_SECRET_KEY is not set");
  await connectDB(config.mongodbUri);
  const orderService = createOrderService({ stockClient: createStockClient(config.api), stripe });
  const paymentService = createPaymentService({ stripe, orderService, reconcileHours: config.stripe.reconcileHours });
  const { checked, paid, refunded, failed } = await paymentService.reconcile();
  console.log(`Reconcile (last ${config.stripe.reconcileHours} h): ${checked} succeeded, ${paid} paid now, ${refunded} refunded, ${failed} failed`);
  if (failed) code = 1;
} catch (error) {
  console.error(`Reconcile failed: ${error.message}`);
  code = 1;
} finally {
  await mongoose.disconnect();
}
process.exit(code);
