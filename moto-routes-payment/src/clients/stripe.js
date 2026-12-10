import Stripe from "stripe";
import { createError, withCode } from "../utils/errors.js";

/*
 * El cliente de Stripe del servicio de pagos (se mueve desde la API). Se crea en server.js con
 * STRIPE_SECRET_KEY y llega a los services por createApp, así los tests ponen testing/fakeStripe.js
 * y ninguno llama a Stripe de verdad.
 *
 * Sin clave, el servicio arranca igual (los pedidos, el barrido y lo demás no dependen de Stripe) y
 * lo que cobra responde 503 PAYMENTS_UNAVAILABLE.
 */

export const paymentsUnavailable = () =>
  withCode(createError("Payments are not available: STRIPE_SECRET_KEY is not set", 503), "PAYMENTS_UNAVAILABLE");

/** El cliente de verdad, o null sin clave. Un reintento de red y 10 s como mucho por llamada. */
export function createStripeClient(secretKey) {
  return secretKey ? new Stripe(secretKey, { maxNetworkRetries: 1, timeout: 10_000 }) : null;
}

/** Comprueba la firma de un webhook (Stripe-Signature) sobre el body en bruto. Lanza si no vale. */
export function constructWebhookEvent(rawBody, signature, secret) {
  return Stripe.webhooks.constructEvent(rawBody, signature, secret);
}
