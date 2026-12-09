import { randomBytes } from "node:crypto";
import Stripe from "stripe";

/**
 * Un Stripe falso para los tests (config/stripe.js setStripeForTests): guarda en memoria lo que se
 * crea, respeta las idempotencyKey como Stripe (la misma clave devuelve lo mismo) y deja cambiar a
 * mano el estado de un PaymentIntent, como si el rider hubiera pagado (o su banco lo rechazara).
 * Así ningún test llama a Stripe de verdad ni necesita una clave.
 *
 *   const stripe = createFakeStripe();
 *   setStripeForTests(stripe);
 *   stripe.setStatus(id, "succeeded");
 */
export function createFakeStripe() {
  // Cada falso con sus propios ids: en Stripe un id nunca se repite
  const prefix = randomBytes(4).toString("hex");
  const intents = new Map();
  const byKey = new Map();
  const refundsMade = [];
  const cancelled = [];
  let next = 0;
  let down = false;
  const copy = (value) => structuredClone(value);

  const notFound = (id) =>
    Object.assign(new Error(`No such payment_intent: '${id}'`), { type: "StripeInvalidRequestError", statusCode: 404, code: "resource_missing" });

  return {
    intents,
    refundsMade,
    cancelled,
    // Para simular que Stripe está caído
    setDown(value) {
      down = value;
    },

    paymentIntents: {
      async create(params, { idempotencyKey } = {}) {
        if (down) throw Object.assign(new Error("connection"), { type: "StripeConnectionError" });
        if (idempotencyKey && byKey.has(idempotencyKey)) return copy(intents.get(byKey.get(idempotencyKey)));
        const id = `pi_${prefix}_${++next}`;
        intents.set(id, {
          id,
          object: "payment_intent",
          amount: params.amount,
          currency: params.currency,
          metadata: { ...params.metadata },
          status: "requires_payment_method",
          client_secret: `${id}_secret_fake`,
          last_payment_error: null,
        });
        if (idempotencyKey) byKey.set(idempotencyKey, id);
        return copy(intents.get(id));
      },
      async retrieve(id) {
        if (!intents.has(id)) throw notFound(id);
        return copy(intents.get(id));
      },
      async cancel(id) {
        const intent = intents.get(id);
        if (!intent) throw notFound(id);
        if (intent.status === "succeeded") {
          throw Object.assign(new Error("You cannot cancel this PaymentIntent because it has a status of succeeded"), { type: "StripeInvalidRequestError" });
        }
        intent.status = "canceled";
        cancelled.push(id);
        return copy(intent);
      },
    },

    // Las firmas de los webhooks, las del SDK de verdad: los tests firman con signWebhook
    webhooks: Stripe.webhooks,

    refunds: {
      async create({ payment_intent }, { idempotencyKey } = {}) {
        const existing = refundsMade.find((refund) => refund.idempotencyKey === idempotencyKey);
        if (existing) return copy(existing);
        const refund = { id: `re_${prefix}_${++next}`, payment_intent, status: "succeeded", idempotencyKey };
        refundsMade.push(refund);
        return copy(refund);
      },
    },

    /** Cambia el estado de un PaymentIntent, como haría Stripe al pagar. */
    setStatus(id, status, changes = {}) {
      Object.assign(intents.get(id), { status, ...changes });
    },
  };
}

/**
 * Un aviso de Stripe firmado como lo firmaría Stripe con ese secreto: { body, signature } para
 * mandarlo a POST /api/payments/webhook.
 */
export function signWebhook(event, secret) {
  const body = JSON.stringify(event);
  return { body, signature: Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) };
}
