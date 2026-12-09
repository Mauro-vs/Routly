import { getStripe, stripeWebhookSecret } from "../config/stripe.js";
import { orderRepository } from "../repositories/order.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { stripeEventRepository } from "../repositories/stripeEvent.repository.js";
import { badRequest, conflict, createError, notFound, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { LatePaymentWithoutSeats, orderService } from "./order.service.js";

/*
 * Stripe como capa de pago (/api/payments). Este service solo habla con Stripe: crea el
 * PaymentIntent de un pedido y pregunta cómo está. Los cambios de estado del pedido, sus reservas
 * y sus plazas los hace order.service.js (markPaid): no se duplica lógica.
 *
 * La API es la única autoridad: el importe sale siempre del pedido (totalCents, calculado por la
 * API) y una reserva solo se confirma cuando Stripe dice succeeded para ESE pedido y ESE importe.
 *
 *   web                          API                                Stripe
 *   POST /payments/:id/intent ─▶ crea o reutiliza el PaymentIntent ─▶ paymentIntents.create
 *                             ◀─ clientSecret
 *   stripe.confirmPayment(clientSecret) ─────────────────────────────▶ cobra (y 3D Secure)
 *   POST /payments/:id/confirm ▶ paymentIntents.retrieve ───────────▶ ¿succeeded?
 *                                orderService.markPaid (transacción)
 *                             ◀─ el pedido pagado
 *
 * Si el rider cierra la pestaña nada más pagar, nadie llama a /confirm: lo cubre el webhook. Stripe
 * avisa a POST /api/payments/webhook (firmado con STRIPE_WEBHOOK_SECRET) y handleWebhookEvent hace
 * lo mismo que /confirm. Los dos acaban en markPaid, que bloquea el pedido: aunque lleguen a la
 * vez, el pedido se confirma una sola vez.
 */

const STRIPE_CURRENCY = "eur";

// Los avisos de Stripe que trata el webhook. Los demás se contestan con 200 sin hacer nada
const WEBHOOK_EVENTS = new Set(["payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.processing"]);

// ---------- Errores ----------

const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");
const orderNotPending = () => withCode(conflict("Order is not pending"), "ORDER_NOT_PENDING");
const orderExpired = () => withCode(conflict("Order has expired"), "ORDER_EXPIRED");
const paymentNotStarted = () => withCode(conflict("The payment of this order has not started"), "PAYMENT_NOT_STARTED");
const paymentMismatch = () => withCode(conflict("The payment does not match the order"), "PAYMENT_MISMATCH");
const paymentNotCompleted = () => withCode(conflict("The payment is not completed yet"), "PAYMENT_NOT_COMPLETED");
const paymentCancelled = () => withCode(conflict("The payment was cancelled"), "PAYMENT_CANCELLED");
const paymentRefunded = () =>
  withCode(conflict("The seats were released before the payment arrived. The payment has been refunded"), "PAYMENT_REFUNDED");

const webhookUnavailable = () =>
  withCode(createError("Stripe webhooks are not available: STRIPE_WEBHOOK_SECRET is not set", 503), "WEBHOOK_UNAVAILABLE");
const signatureInvalid = () => withCode(badRequest("Invalid Stripe signature"), "WEBHOOK_SIGNATURE_INVALID");

function paymentFailed(message) {
  const error = withCode(createError("The payment was declined", 402), "PAYMENT_FAILED");
  if (message) error.details = [{ field: "payment", message }];
  return error;
}

// Un fallo de Stripe (red, clave mala, caída): 502, el cliente puede reintentar. El detalle, solo en
// el log del servidor
async function stripeCall(fn) {
  try {
    return await fn(getStripe());
  } catch (error) {
    if (error?.status) throw error;
    console.error("Stripe error:", error?.type ?? error?.name, error?.message);
    throw withCode(createError("The payment provider failed. Try again", 502), "PAYMENT_PROVIDER_ERROR");
  }
}

// ---------- Ayudas ----------

// Si un PaymentIntent es de ese pedido y de su importe: lo que cobra Stripe tiene que ser lo que
// calculó la API, nunca otra cosa
const matches = (paymentIntent, order) =>
  paymentIntent.metadata?.orderId === String(order._id) &&
  paymentIntent.amount === order.totalCents &&
  paymentIntent.currency === STRIPE_CURRENCY;

// Lo que necesita la web para pintar el formulario de pago de Stripe
const presentIntent = (paymentIntent, order) => ({
  clientSecret: paymentIntent.client_secret,
  amountCents: order.totalCents,
  currency: order.currency,
  expiresAt: order.expiresAt,
});

async function ownOrder(user, orderId) {
  const order = await orderRepository.findByIdForUser(orderId, user.id);
  if (!order) throw orderNotFound();
  return order;
}

// Cobrado tarde y sin plazas: se devuelve el dinero. La clave fija hace que, aunque llegue dos veces
// (la web y el webhook), Stripe reembolse una sola
async function refund(order, paymentIntent) {
  const refunded = await stripeCall((stripe) =>
    stripe.refunds.create({ payment_intent: paymentIntent.id }, { idempotencyKey: `refund-${paymentIntent.id}` })
  );
  await paymentRepository.updateByOrder(order._id, {
    state: "refunded",
    refundId: refunded.id,
    stripePaymentIntentId: paymentIntent.id,
    stripeStatus: paymentIntent.status,
  });
}

// Stripe ha cobrado: confirma el pedido (markPaid) o, si pagó tarde y ya no caben, devuelve el
// dinero. Devuelve el pedido pagado, o null si se ha reembolsado. Con `record` (el webhook), el
// evento queda marcado como tratado en los dos casos
async function markPaidOrRefund(order, paymentIntent, { now = new Date(), record } = {}) {
  try {
    return await orderService.markPaid(order._id, paymentIntent, now, { record });
  } catch (error) {
    if (!(error instanceof LatePaymentWithoutSeats)) throw error;
    await refund(order, paymentIntent);
    if (record) await record();
    return null;
  }
}

// El mismo evento a la vez dos veces: el segundo choca con el índice único de stripe_events
const isDuplicateEvent = (error) => error?.code === 11000 && error.keyPattern?.eventId !== undefined;

// ---------- El service ----------

export const paymentService = {
  /**
   * El PaymentIntent del pedido: uno por pedido. Si ya existe (doble clic, recargar la página),
   * se reutiliza; si no, se crea con una clave de idempotencia fija, así dos peticiones a la vez
   * reciben de Stripe el mismo y nunca hay dos cobros.
   */
  async createIntent(user, orderId, now = new Date()) {
    const order = await ownOrder(user, orderId);
    if (order.state !== "pending") throw orderNotPending();
    if (order.expiresAt <= now) throw orderExpired();

    const payment = await paymentRepository.findByOrder(order._id);
    if (payment.stripePaymentIntentId) {
      const existing = await stripeCall((stripe) => stripe.paymentIntents.retrieve(payment.stripePaymentIntentId));
      if (existing.status === "canceled") throw paymentCancelled();
      if (!matches(existing, order)) throw paymentMismatch();
      return presentIntent(existing, order);
    }

    const created = await stripeCall((stripe) =>
      stripe.paymentIntents.create(
        {
          amount: order.totalCents,
          currency: STRIPE_CURRENCY,
          automatic_payment_methods: { enabled: true },
          description: `Routly ${order.code}`,
          metadata: { orderId: String(order._id), orderCode: order.code, userId: String(order.userId) },
        },
        { idempotencyKey: `order-${order._id}-intent` }
      )
    );
    // Solo si el pago no tenía ya uno: con la misma clave, Stripe ha devuelto el mismo a las dos
    await paymentRepository.setPaymentIntent(order._id, created.id);
    return presentIntent(created, order);
  },

  /**
   * Después de que la web confirme el pago con Stripe: pregunta a Stripe cómo está el PaymentIntent
   * del pedido y actúa (applyPaymentIntent). Idempotente: un pedido ya pagado se devuelve tal cual.
   * Devuelve { status, order }: 200 pagado, 202 Stripe aún lo está procesando.
   */
  async confirm(user, orderId) {
    const order = await ownOrder(user, orderId);
    if (order.state === "paid") return { status: 200, order: await orderService.find(user, orderId) };
    const payment = await paymentRepository.findByOrder(order._id);
    if (payment.state === "refunded") throw paymentRefunded();
    if (!payment.stripePaymentIntentId) throw paymentNotStarted();

    const paymentIntent = await stripeCall((stripe) => stripe.paymentIntents.retrieve(payment.stripePaymentIntentId));
    return paymentService.applyPaymentIntent(order, paymentIntent);
  },

  /**
   * Lo que toca hacer con un PaymentIntent según lo que diga Stripe. Lo usan /confirm y el webhook.
   *
   *   succeeded                orderService.markPaid → 200 con el pedido pagado
   *   processing               el pago pasa a processing → 202 (el webhook lo cerrará)
   *   requires_payment_method  con un error de Stripe: tarjeta rechazada → 402 PAYMENT_FAILED; el
   *                            pedido sigue pending y se puede probar otra mientras no caduque
   *   canceled                 409 PAYMENT_CANCELLED
   *   el resto                 409 PAYMENT_NOT_COMPLETED (falta 3D Secure, por ejemplo)
   */
  async applyPaymentIntent(order, paymentIntent) {
    if (!matches(paymentIntent, order)) {
      console.error(`PaymentIntent ${paymentIntent.id} does not match order ${order._id}`);
      throw paymentMismatch();
    }

    switch (paymentIntent.status) {
      case "succeeded": {
        const paid = await markPaidOrRefund(order, paymentIntent);
        if (!paid) throw paymentRefunded();
        return { status: 200, order: paid };
      }
      case "processing":
        await paymentRepository.updateUnpaid(order._id, { state: "processing", stripeStatus: paymentIntent.status });
        return { status: 202, order: await orderService.findById(order._id) };
      case "requires_payment_method": {
        const message = paymentIntent.last_payment_error?.message;
        if (!message) throw paymentNotCompleted();
        await paymentRepository.updateUnpaid(order._id, { state: "failed", stripeStatus: paymentIntent.status, lastError: message });
        throw paymentFailed(message);
      }
      case "canceled":
        throw paymentCancelled();
      default:
        throw paymentNotCompleted();
    }
  },

  /**
   * Comprueba que el aviso viene de Stripe: la firma (cabecera Stripe-Signature) se calcula sobre el
   * body tal cual llegó, por eso la ruta lo recibe en bruto (express.raw). Devuelve el evento.
   */
  verifyWebhook(rawBody, signature) {
    const secret = stripeWebhookSecret();
    if (!secret) throw webhookUnavailable();
    const stripe = getStripe();
    try {
      return stripe.webhooks.constructEvent(rawBody, signature ?? "", secret);
    } catch {
      throw signatureInvalid();
    }
  },

  /**
   * Trata un aviso de Stripe, una sola vez aunque llegue repetido (stripe_events):
   *
   *   payment_intent.succeeded       como /confirm: markPaid, o reembolso si pagó tarde sin plazas
   *   payment_intent.processing      el pago pasa a processing
   *   payment_intent.payment_failed  el pago pasa a failed con el motivo
   *   cualquier otro                 nada
   *
   * El evento se marca como tratado en la misma transacción que el cambio. Si algo falla, lanza el
   * error: la ruta responde 500 y Stripe lo reintenta más tarde. Un PaymentIntent que no es de
   * ningún pedido de Routly (stripe trigger) o que no cuadra con su pedido se marca y no se toca.
   * Devuelve qué ha hecho (para el log y los tests).
   */
  async handleWebhookEvent(event, now = new Date()) {
    if (!WEBHOOK_EVENTS.has(event.type)) return "ignored";
    if (await stripeEventRepository.exists(event.id)) return "duplicate";

    const paymentIntent = event.data.object;
    const record = (session) => stripeEventRepository.record(event, { session, now });
    try {
      const payment = await paymentRepository.findByPaymentIntent(paymentIntent.id);
      const order = payment && (await orderRepository.findById(payment.orderId));
      if (!order) {
        await record();
        return "unknown";
      }
      if (!matches(paymentIntent, order)) {
        console.error(`PaymentIntent ${paymentIntent.id} does not match order ${order._id}`);
        await record();
        return "mismatch";
      }

      if (event.type === "payment_intent.succeeded") {
        return (await markPaidOrRefund(order, paymentIntent, { now, record })) ? "paid" : "refunded";
      }
      const changes =
        event.type === "payment_intent.processing"
          ? { state: "processing", stripeStatus: paymentIntent.status }
          : {
              state: "failed",
              stripeStatus: paymentIntent.status,
              lastError: paymentIntent.last_payment_error?.message ?? "The payment was declined",
            };
      await withTransaction(async (session) => {
        await record(session);
        await paymentRepository.updateUnpaid(order._id, changes, { session });
      });
      return changes.state;
    } catch (error) {
      if (isDuplicateEvent(error)) return "duplicate";
      throw error;
    }
  },
};
