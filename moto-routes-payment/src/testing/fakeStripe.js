import { randomBytes } from "node:crypto";
import Stripe from "stripe";

/**
 * Un Stripe falso para los tests (se pasa a createApp como stripe): guarda en memoria lo que se
 * crea, respeta las idempotencyKey como Stripe (la misma clave devuelve lo mismo) y deja cambiar a
 * mano el estado de un PaymentIntent, como si el rider hubiera pagado (o su banco lo rechazara).
 * Así ningún test llama a Stripe de verdad ni necesita una clave. Viene de la API (fase 4), con los
 * reembolsos parciales y el listado de la reconciliación.
 *
 *   const stripe = createFakeStripe();
 *   stripe.setStatus(id, "succeeded");
 *   stripe.setDown(true)                  Stripe no responde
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

  const connectionError = () => Object.assign(new Error("connection"), { type: "StripeConnectionError" });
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
        if (down) throw connectionError();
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
          created: Math.floor(Date.now() / 1000),
        });
        if (idempotencyKey) byKey.set(idempotencyKey, id);
        return copy(intents.get(id));
      },
      async retrieve(id) {
        if (down) throw connectionError();
        if (!intents.has(id)) throw notFound(id);
        return copy(intents.get(id));
      },
      async cancel(id) {
        if (down) throw connectionError();
        const intent = intents.get(id);
        if (!intent) throw notFound(id);
        if (intent.status === "succeeded") {
          throw Object.assign(new Error("You cannot cancel this PaymentIntent because it has a status of succeeded"), { type: "StripeInvalidRequestError" });
        }
        intent.status = "canceled";
        cancelled.push(id);
        return copy(intent);
      },
      // Como Stripe: de los más nuevos a los más viejos, por páginas (starting_after)
      async list({ created, limit = 10, starting_after: startingAfter } = {}) {
        if (down) throw connectionError();
        let all = [...intents.values()].filter((intent) => !created?.gte || intent.created >= created.gte).reverse();
        if (startingAfter) all = all.slice(all.findIndex((intent) => intent.id === startingAfter) + 1);
        return { object: "list", data: copy(all.slice(0, limit)), has_more: all.length > limit };
      },
    },

    // Las firmas de los webhooks, las del SDK de verdad: los tests firman con signWebhook
    webhooks: Stripe.webhooks,

    refunds: {
      async create({ payment_intent, amount, metadata }, { idempotencyKey } = {}) {
        if (down) throw connectionError();
        const existing = refundsMade.find((refund) => refund.idempotencyKey === idempotencyKey);
        if (existing) return copy(existing);
        const intent = intents.get(payment_intent);
        const refund = {
          id: `re_${prefix}_${++next}`,
          payment_intent,
          amount: amount ?? intent?.amount,
          metadata: { ...metadata },
          status: "succeeded",
          idempotencyKey,
        };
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
 * mandarlo a POST /payments/webhook.
 */
export function signWebhook(event, secret) {
  const body = JSON.stringify(event);
  return { body, signature: Stripe.webhooks.generateTestHeaderString({ payload: body, secret }) };
}
