import { getStripe } from "../config/stripe.js";
import { orderRepository } from "../repositories/order.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { conflict, createError, notFound, withCode } from "../utils/errors.js";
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
 */

const STRIPE_CURRENCY = "eur";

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
      case "succeeded":
        try {
          return { status: 200, order: await orderService.markPaid(order._id, paymentIntent) };
        } catch (error) {
          if (!(error instanceof LatePaymentWithoutSeats)) throw error;
          await refund(order, paymentIntent);
          throw paymentRefunded();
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
};
