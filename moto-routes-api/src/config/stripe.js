import Stripe from "stripe";
import { createError, withCode } from "../utils/errors.js";

/*
 * El cliente de Stripe de la API. La clave secreta (STRIPE_SECRET_KEY, sk_test_... en modo de
 * prueba) solo está en el .env de la API: nunca llega a la web ni a git. La web usa la publicable.
 *
 * Sin clave la API arranca igual (el resto no depende de Stripe), y los endpoints de pago
 * responden 503 PAYMENTS_UNAVAILABLE. Los tests nunca llaman a Stripe de verdad: ponen un Stripe
 * falso con setStripeForTests (testing/fakeStripe.js).
 */

let client = null;
let fake = null;

const unavailable = () => withCode(createError("Payments are not available: STRIPE_SECRET_KEY is not set", 503), "PAYMENTS_UNAVAILABLE");

/** El cliente de Stripe (se crea la primera vez). Sin STRIPE_SECRET_KEY, 503. */
export function getStripe() {
  if (fake) return fake;
  const key = process.env.STRIPE_SECRET_KEY;
  if (!key) throw unavailable();
  client ??= new Stripe(key);
  return client;
}

/** El secreto con el que Stripe firma los webhooks (whsec_...). */
export function stripeWebhookSecret() {
  return process.env.STRIPE_WEBHOOK_SECRET || null;
}

/** Solo para los tests: un Stripe falso, o null para volver al de verdad. */
export function setStripeForTests(stripe) {
  fake = stripe;
}
