import { constructWebhookEvent, paymentsUnavailable } from "../clients/stripe.js";
import { orderRepository } from "../repositories/order.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { stripeEventRepository } from "../repositories/stripeEvent.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { conflict, createError, notFound, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { LatePaymentWithoutSeats } from "./order.service.js";

/*
 * Stripe como capa de pago (se mueve desde la API). Este service solo habla con Stripe: crea el
 * PaymentIntent de un pedido, pregunta cómo está, reembolsa y reconcilia. Dar un pedido por pagado
 * lo hace orderService.markPaid (y las plazas, la API): no se duplica lógica.
 *
 * Este servicio es la única autoridad: el importe sale siempre del pedido (totalCents) y un pedido
 * solo se paga cuando Stripe dice succeeded para ESE pedido y ESE importe.
 *
 *   web                                   pagos                              Stripe
 *   POST /payments/orders/:id/intent ───▶ crea o reutiliza el PaymentIntent ─▶ paymentIntents.create
 *                                     ◀── clientSecret
 *   stripe.confirmPayment(clientSecret) ──────────────────────────────────────▶ cobra (y 3D Secure)
 *   POST /payments/orders/:id/confirm ──▶ paymentIntents.retrieve ────────────▶ ¿succeeded?
 *                                         orderService.markPaid (y confirm en la API)
 *                                     ◀── el pedido pagado
 *
 * Si el rider cierra la pestaña nada más pagar, nadie llama a /confirm: lo cubre el webhook
 * (POST /payments/webhook, firmado con STRIPE_WEBHOOK_SECRET), y si también se pierde, la
 * reconciliación (npm run reconcile). Todos acaban en markPaid, que bloquea el pedido.
 */

const STRIPE_CURRENCY = "eur";
// Los avisos de Stripe que trata el webhook. Los demás se contestan con 200 sin hacer nada
const WEBHOOK_EVENTS = new Set(["payment_intent.succeeded", "payment_intent.payment_failed", "payment_intent.processing"]);

// ---------- Errores ----------

const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");
const orderNotPending = () => withCode(conflict("Order is not pending"), "ORDER_NOT_PENDING");
const orderExpired = () => withCode(conflict("Order has expired"), "ORDER_EXPIRED");
const orderNotPaid = () => withCode(conflict("Only paid orders can be refunded"), "ORDER_NOT_PAID");
const paymentNotStarted = () => withCode(conflict("The payment of this order has not started"), "PAYMENT_NOT_STARTED");
const paymentMismatch = () => withCode(conflict("The payment does not match the order"), "PAYMENT_MISMATCH");
const paymentNotCompleted = () => withCode(conflict("The payment is not completed yet"), "PAYMENT_NOT_COMPLETED");
const paymentCancelled = () => withCode(conflict("The payment was cancelled"), "PAYMENT_CANCELLED");
const paymentRefunded = () =>
  withCode(conflict("The seats were released before the payment arrived. The payment has been refunded"), "PAYMENT_REFUNDED");
const ticketsNotRefundable = (ids) => {
  const error = withCode(conflict("Some tickets cannot be refunded"), "TICKETS_NOT_REFUNDABLE");
  error.details = ids.map((id) => ({ field: `ticketIds.${id}`, message: "not a valid ticket of this order" }));
  return error;
};
const webhookUnavailable = () =>
  withCode(createError("Stripe webhooks are not available: STRIPE_WEBHOOK_SECRET is not set", 503), "WEBHOOK_UNAVAILABLE");
const signatureInvalid = () => withCode(createError("Invalid Stripe signature", 400), "WEBHOOK_SIGNATURE_INVALID");

function paymentFailed(message) {
  const error = withCode(createError("The payment was declined", 402), "PAYMENT_FAILED");
  if (message) error.details = [{ field: "payment", message }];
  return error;
}

// ---------- Ayudas ----------

// Si un PaymentIntent es de ese pedido y de su importe: lo que cobra Stripe tiene que ser lo que
// calculó este servicio, nunca otra cosa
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

// El mismo evento a la vez dos veces: el segundo choca con el índice único de stripe_events
const isDuplicateEvent = (error) => error?.code === 11000 && error.keyPattern?.eventId !== undefined;

export function createPaymentService({ stripe, orderService, webhookSecret = null, reconcileHours = 48 }) {
  // Un fallo de Stripe (red, clave mala, caída): 502, el cliente puede reintentar. El detalle, solo
  // en el log del servidor
  async function stripeCall(fn) {
    if (!stripe) throw paymentsUnavailable();
    try {
      return await fn(stripe);
    } catch (error) {
      if (error?.status) throw error;
      console.error("Stripe error:", error?.type ?? error?.name, error?.message);
      throw withCode(createError("The payment provider failed. Try again", 502), "PAYMENT_PROVIDER_ERROR");
    }
  }

  async function ownOrder(user, orderId) {
    const order = await orderRepository.findByIdForUser(orderId, user.id);
    if (!order) throw orderNotFound();
    return order;
  }

  // Cobrado tarde y sin plazas: se devuelve el dinero. La clave fija hace que, aunque llegue dos
  // veces (la web, el webhook o la reconciliación), Stripe reembolse una sola
  async function refundLate(order, paymentIntent) {
    const refunded = await stripeCall((client) =>
      client.refunds.create(
        { payment_intent: paymentIntent.id, metadata: { orderId: String(order._id), reason: "late_payment_without_seats" } },
        { idempotencyKey: `refund-${paymentIntent.id}` }
      )
    );
    await paymentRepository.updateByOrder(order._id, {
      state: "refunded",
      refundId: refunded.id,
      stripePaymentIntentId: paymentIntent.id,
      stripeStatus: paymentIntent.status,
    });
  }

  // Stripe ha cobrado: markPaid o, si pagó tarde y ya no caben, reembolso. Devuelve el pedido
  // pagado, o null si se ha reembolsado. Con `record` (el webhook), el evento queda marcado como
  // tratado en los dos casos
  async function markPaidOrRefund(order, paymentIntent, { now = new Date(), record, requestId } = {}) {
    try {
      return await orderService.markPaid(order._id, paymentIntent, { now, record, requestId });
    } catch (error) {
      if (!(error instanceof LatePaymentWithoutSeats)) throw error;
      await refundLate(order, paymentIntent);
      if (record) await record();
      return null;
    }
  }

  const service = {
    /**
     * El PaymentIntent del pedido: uno por pedido. Si ya existe (doble clic, recargar la página), se
     * reutiliza; si no, se crea con una clave de idempotencia fija (order-<id>-intent), así dos
     * peticiones a la vez reciben de Stripe el mismo y nunca hay dos cobros.
     */
    async createIntent(user, orderId, { now = new Date(), requestId } = {}) {
      const order = await ownOrder(user, orderId);
      if (order.state !== "pending") throw orderNotPending();
      if (order.expiresAt <= now) throw orderExpired();

      const payment = await paymentRepository.findByOrder(order._id);
      if (payment.stripePaymentIntentId) {
        const existing = await stripeCall((client) => client.paymentIntents.retrieve(payment.stripePaymentIntentId));
        if (existing.status === "canceled") throw paymentCancelled();
        if (!matches(existing, order)) throw paymentMismatch();
        return presentIntent(existing, order);
      }

      const created = await stripeCall((client) =>
        client.paymentIntents.create(
          {
            amount: order.totalCents,
            currency: STRIPE_CURRENCY,
            automatic_payment_methods: { enabled: true },
            description: `Routly ${order.code}`,
            // requestId: para seguir la compra desde el Dashboard de Stripe hasta los registros
            metadata: { orderId: String(order._id), orderCode: order.code, userId: String(order.userId), ...(requestId && { requestId }) },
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
     * y actúa (applyPaymentIntent). Idempotente: un pedido ya pagado se devuelve tal cual.
     * Devuelve { status, order }: 200 pagado, 202 Stripe aún lo está procesando.
     */
    async confirm(user, orderId, { requestId } = {}) {
      const order = await ownOrder(user, orderId);
      if (order.state === "paid") return { status: 200, order: await orderService.withDetails(order) };
      const payment = await paymentRepository.findByOrder(order._id);
      if (payment.state === "refunded") throw paymentRefunded();
      if (!payment.stripePaymentIntentId) throw paymentNotStarted();

      const paymentIntent = await stripeCall((client) => client.paymentIntents.retrieve(payment.stripePaymentIntentId));
      return service.applyPaymentIntent(order, paymentIntent, { requestId });
    },

    /**
     * Lo que toca hacer con un PaymentIntent según lo que diga Stripe:
     *
     *   succeeded                markPaid → 200 con el pedido pagado (o 409 PAYMENT_REFUNDED si
     *                            pagó tarde y ya no cabían)
     *   processing               el pago pasa a processing → 202 (el webhook lo cerrará)
     *   requires_payment_method  con un error de Stripe: tarjeta rechazada → 402 PAYMENT_FAILED; el
     *                            pedido sigue pending y se puede probar otra mientras no caduque
     *   canceled                 409 PAYMENT_CANCELLED
     *   el resto                 409 PAYMENT_NOT_COMPLETED (falta 3D Secure, por ejemplo)
     */
    async applyPaymentIntent(order, paymentIntent, { requestId } = {}) {
      if (!matches(paymentIntent, order)) {
        console.error(`PaymentIntent ${paymentIntent.id} does not match order ${order._id}`);
        throw paymentMismatch();
      }

      switch (paymentIntent.status) {
        case "succeeded": {
          const paid = await markPaidOrRefund(order, paymentIntent, { requestId });
          if (!paid) throw paymentRefunded();
          return { status: 200, order: paid };
        }
        case "processing":
          await paymentRepository.updateUnpaid(order._id, { state: "processing", stripeStatus: paymentIntent.status });
          return { status: 202, order: await orderService.withDetails(order) };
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
     * Comprueba que el aviso viene de Stripe: la firma (Stripe-Signature) se calcula sobre el body tal
     * cual llegó, por eso la ruta lo recibe en bruto (express.raw). Devuelve el evento.
     */
    verifyWebhook(rawBody, signature) {
      if (!webhookSecret) throw webhookUnavailable();
      try {
        return constructWebhookEvent(rawBody, signature ?? "", webhookSecret);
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
     * El evento se marca como tratado en la misma transacción que el cambio. Si algo falla (la API
     * caída, por ejemplo), lanza: la ruta responde 500 y Stripe lo reintenta más tarde. Un
     * PaymentIntent que no es de ningún pedido de Routly o que no cuadra se marca y no se toca.
     * Devuelve qué ha hecho (para el log y los tests).
     */
    async handleWebhookEvent(event, { now = new Date(), requestId } = {}) {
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
          return (await markPaidOrRefund(order, paymentIntent, { now, record, requestId })) ? "paid" : "refunded";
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

    /**
     * El admin devuelve un pedido pagado, entero o unas entradas (ticketIds), con su motivo:
     *   1. Stripe: un reembolso del importe de esas entradas, con una clave fija por pedido y
     *      entradas (repetirlo, o dos a la vez, da el mismo reembolso)
     *   2. una transacción: las entradas pasan a refunded, el reembolso se apunta en el pago
     *      (partially_refunded o refunded) y el pedido suma refundedCents (refunded si no queda
     *      ninguna entrada válida)
     *   3. la API suelta esas plazas (release parcial, releaseId = id del reembolso). Si no responde,
     *      el barrido lo reintenta (refunds[].stockReleased)
     * Repetir el mismo reembolso devuelve el pedido sin hacer nada. Devuelve el pedido con todo.
     */
    async refund(orderId, { ticketIds, reason }, { requestId, now = new Date() } = {}) {
      const order = await orderRepository.findById(orderId);
      if (!order) throw orderNotFound();
      if (order.state !== "paid" && order.state !== "refunded") throw orderNotPaid();
      const payment = await paymentRepository.findByOrder(order._id);
      const tickets = await ticketRepository.findByOrder(order._id);

      const wanted = ticketIds ? [...new Set(ticketIds.map(String))] : tickets.filter((ticket) => ticket.state === "valid").map((ticket) => String(ticket._id));
      const chosen = tickets.filter((ticket) => wanted.includes(String(ticket._id)));
      const unknown = wanted.filter((id) => !chosen.some((ticket) => String(ticket._id) === id));
      if (unknown.length) throw ticketsNotRefundable(unknown);

      // El mismo reembolso otra vez (doble clic): ya está hecho
      const key = [...wanted].sort().join(",");
      const done = payment.refunds.find((refund) => refund.ticketIds.map(String).sort().join(",") === key);
      if (done && chosen.every((ticket) => ticket.state === "refunded")) return orderService.withDetails(order);

      const notValid = chosen.filter((ticket) => ticket.state !== "valid").map((ticket) => String(ticket._id));
      if (notValid.length || !chosen.length) throw ticketsNotRefundable(notValid);

      const amountCents = chosen.reduce((sum, ticket) => sum + ticket.priceCents, 0);
      const refunded = await stripeCall((client) =>
        client.refunds.create(
          { payment_intent: payment.stripePaymentIntentId, amount: amountCents, metadata: { orderId: String(order._id), ticketIds: key.slice(0, 450), ...(requestId && { requestId }) } },
          { idempotencyKey: `refund-${order._id}-${key}` }
        )
      );

      const lines = Object.values(
        chosen.reduce((byDeparture, ticket) => {
          const id = String(ticket.departureId);
          byDeparture[id] ??= { departureId: ticket.departureId, seats: 0 };
          byDeparture[id].seats++;
          return byDeparture;
        }, {})
      );
      const refund = { refundId: refunded.id, amountCents, ticketIds: chosen.map((ticket) => ticket._id), reason, lines, stockReleased: false, createdAt: now };

      await withTransaction(async (session) => {
        await orderRepository.lock(order._id, { session });
        const { modifiedCount } = await ticketRepository.refund(order._id, refund.ticketIds, { session });
        // Otro reembolso a la vez ya las devolvió: no se apunta dos veces
        if (modifiedCount !== refund.ticketIds.length) return;
        const left = tickets.filter((ticket) => ticket.state === "valid" && !wanted.includes(String(ticket._id))).length;
        const added = await paymentRepository.addRefund(order._id, refund, { state: left ? "partially_refunded" : "refunded", session });
        if (!added) return;
        await orderRepository.updateById(
          order._id,
          { $inc: { refundedCents: amountCents }, ...(left === 0 && { state: "refunded", stockState: "released", stockReleaseReason: "refund" }) },
          { session }
        );
      });

      await orderService.releaseRefund(order._id, refund, { requestId });
      return orderService.withDetails(await orderRepository.findById(order._id));
    },

    /**
     * La última red de seguridad del dinero: los PaymentIntents succeeded de las últimas
     * RECONCILE_HOURS horas cuyo pedido no está pagado (se perdió el webhook y nadie llamó a
     * /confirm) pasan por markPaid, o se reembolsan si ya no caben. Idempotente: lo ya pagado o
     * reembolsado se salta. Devuelve { checked, paid, refunded, failed }.
     */
    async reconcile({ now = new Date(), requestId } = {}) {
      const since = Math.floor((now.getTime() - reconcileHours * 60 * 60 * 1000) / 1000);
      const summary = { checked: 0, paid: 0, refunded: 0, failed: 0 };
      let startingAfter;
      for (;;) {
        const page = await stripeCall((client) =>
          client.paymentIntents.list({ created: { gte: since }, limit: 100, ...(startingAfter && { starting_after: startingAfter }) })
        );
        for (const paymentIntent of page.data) {
          if (paymentIntent.status !== "succeeded" || !paymentIntent.metadata?.orderId) continue;
          summary.checked++;
          const order = await orderRepository.findById(paymentIntent.metadata.orderId).catch(() => null);
          if (!order || order.state === "paid" || order.state === "refunded" || !matches(paymentIntent, order)) continue;
          const payment = await paymentRepository.findByOrder(order._id);
          if (payment?.state === "refunded") continue;
          try {
            if (!payment.stripePaymentIntentId) await paymentRepository.setPaymentIntent(order._id, paymentIntent.id);
            if (await markPaidOrRefund(order, paymentIntent, { now, requestId })) summary.paid++;
            else summary.refunded++;
          } catch (error) {
            console.error(`Reconciling order ${order._id} failed: ${error.message}`);
            summary.failed++;
          }
        }
        if (!page.has_more || !page.data.length) break;
        startingAfter = page.data.at(-1).id;
      }
      return summary;
    },
  };
  return service;
}
