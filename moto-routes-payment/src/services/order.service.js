import { orderRepository } from "../repositories/order.repository.js";
import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { conflict, notFound, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { presentOrder } from "./order.presenter.js";

/*
 * Los pedidos después del checkout: leerlos, cancelarlos, el barrido de los que caducan y markPaid,
 * la ÚNICA función que da un pedido por pagado (la usan /confirm, el webhook y la reconciliación).
 *
 * Todo lo que cambia un pedido empieza con orderRepository.lock dentro de una transacción: pagar,
 * cancelar, caducar y soltar plazas van uno detrás de otro, nunca a la vez.
 *
 * Cerrar un pedido sin pagar (caducado o cancelado) es en dos tiempos, para no perder nunca una
 * liberación de plazas:
 *   1. una transacción: pedido expired/cancelled, entradas igual, pago cancelled y
 *      stockState = release_pending (con su motivo)
 *   2. release en la API (con el pedido bloqueado, así un pago tardío que llega a la vez espera); si
 *      responde, stockState = released. Si no, se queda en release_pending y el barrido lo reintenta
 *      cada minuto (release es idempotente en la API)
 * Y se cancela su PaymentIntent en Stripe, si tenía (lo mejor posible: si falla, solo se avisa).
 */

const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");
const orderNotPending = () => withCode(conflict("Order is not pending"), "ORDER_NOT_PENDING");

/** Pagó tarde y las plazas ya no están (SEATS_GONE en la API): hay que devolver el dinero. */
export class LatePaymentWithoutSeats extends Error {
  constructor() {
    super("The seats were released before the payment arrived");
  }
}

const isAdmin = (user) => user.role === "admin";

export function createOrderService({ stockClient, stripe = null }) {
  async function withDetails(order) {
    const [items, payment, tickets] = await Promise.all([
      orderItemRepository.findByOrder(order._id),
      paymentRepository.findByOrder(order._id),
      ticketRepository.findByOrder(order._id),
    ]);
    return presentOrder(order, { items, payment, tickets });
  }

  // El paso 1 de cerrar: null si ya no estaba pending (otro lo cerró o lo pagó antes)
  function close(orderId, state, now, { userId } = {}) {
    return withTransaction(async (session) => {
      const order = await orderRepository.lock(orderId, { session });
      if (!order || (userId && String(order.userId) !== String(userId))) throw orderNotFound();
      if (order.state !== "pending") return null;
      const closed = await orderRepository.updateById(
        orderId,
        { state, [`${state}At`]: now, stockState: "release_pending", stockReleaseReason: state },
        { session }
      );
      await ticketRepository.closeUnpaid(orderId, state, { session });
      await paymentRepository.cancelUnpaid(orderId, { session });
      return closed;
    });
  }

  // El paso 2: suelta las plazas en la API con el pedido bloqueado. true si quedan soltadas
  async function releaseStock(orderId, reason, { requestId } = {}) {
    try {
      return await withTransaction(async (session) => {
        const order = await orderRepository.lock(orderId, { session });
        // Mientras tanto llegó un pago tardío y las confirmó: no hay nada que soltar
        if (order?.stockState !== "release_pending") return order?.stockState === "released";
        await stockClient.release(String(orderId), { reason }, { requestId });
        await orderRepository.updateById(orderId, { stockState: "released" }, { session });
        return true;
      });
    } catch (error) {
      console.error(`[${requestId ?? "-"}] Releasing the seats of order ${orderId} failed (${error.message}): retry in the next sweep`);
      return false;
    }
  }

  // Lo mejor posible: un PaymentIntent cancelado ya no se puede pagar. Si ya se cobró, Stripe dice que
  // no y el pago llegará por el webhook (pago tardío)
  async function cancelPaymentIntent(orderId) {
    const payment = await paymentRepository.findByOrder(orderId);
    if (!stripe || !payment?.stripePaymentIntentId) return;
    try {
      await stripe.paymentIntents.cancel(payment.stripePaymentIntentId);
    } catch (error) {
      console.warn(`Could not cancel the PaymentIntent of order ${orderId}: ${error.message}`);
    }
  }

  // Las plazas de un reembolso que no se soltaron (la API no respondió): con el mismo releaseId
  async function releaseRefund(orderId, refund, { requestId } = {}) {
    try {
      await stockClient.release(String(orderId), { reason: "refund", releaseId: refund.refundId, lines: refund.lines.map(({ departureId, seats }) => ({ departureId: String(departureId), seats })) }, { requestId });
    } catch (error) {
      console.error(`[${requestId ?? "-"}] Releasing the seats of refund ${refund.refundId} failed (${error.message}): retry in the next sweep`);
      return false;
    }
    await paymentRepository.markRefundReleased(orderId, refund.refundId);
    return true;
  }

  return {
    withDetails,
    releaseRefund,

    /** Mis compras, de la más reciente a la más antigua, con líneas y estado del pago (sin entradas). */
    async mine(user, { page, limit }) {
      const [orders, total] = await Promise.all([
        orderRepository.findByUser(user.id, { skip: (page - 1) * limit, limit }),
        orderRepository.countByUser(user.id),
      ]);
      const ids = orders.map((order) => order._id);
      const [items, payments] = await Promise.all([orderItemRepository.findByOrders(ids), paymentRepository.findByOrders(ids)]);
      const itemsOf = (id) => items.filter((item) => String(item.orderId) === String(id));
      const paymentOf = (id) => payments.find((payment) => String(payment.orderId) === String(id)) ?? null;
      return { data: orders.map((order) => presentOrder(order, { items: itemsOf(order._id), payment: paymentOf(order._id) })), total };
    },

    /** Un pedido con todo: su dueño o el admin. El de otro es 404, como si no existiera. */
    async find(user, id) {
      const order = isAdmin(user) ? await orderRepository.findById(id) : await orderRepository.findByIdForUser(id, user.id);
      if (!order) throw orderNotFound();
      return withDetails(order);
    },

    /** El comprador cancela un pedido sin pagar: sus plazas vuelven a la salida. */
    async cancel(user, id, { requestId, now = new Date() } = {}) {
      const closed = await close(id, "cancelled", now, { userId: user.id });
      if (!closed) throw orderNotPending();
      await releaseStock(id, "cancelled", { requestId });
      await cancelPaymentIntent(id);
      return withDetails(await orderRepository.findById(id));
    },

    /**
     * El barrido (server.js, cada minuto; y POST /payments/admin/orders/expire):
     *   1. reintenta las liberaciones pendientes de antes (pedidos y reembolsos de entradas)
     *   2. caduca los pending con el plazo pasado, suelta sus plazas y cancela su PaymentIntent
     * Devuelve { expired, released, releasePending }.
     */
    async sweep(now = new Date()) {
      let released = 0;
      for (const order of await orderRepository.findReleasePending()) {
        if (await releaseStock(order._id, order.stockReleaseReason ?? "expired")) released++;
      }
      for (const payment of await paymentRepository.findPendingStockReleases()) {
        for (const refund of payment.refunds.filter((candidate) => !candidate.stockReleased)) {
          if (await releaseRefund(payment.orderId, refund)) released++;
        }
      }
      let expired = 0;
      for (const id of await orderRepository.findExpiredIds(now)) {
        if (!(await close(id, "expired", now))) continue;
        expired++;
        if (await releaseStock(id, "expired")) released++;
        await cancelPaymentIntent(id);
      }
      const releasePending =
        (await orderRepository.findReleasePending()).length +
        (await paymentRepository.findPendingStockReleases()).reduce((sum, payment) => sum + payment.refunds.filter((refund) => !refund.stockReleased).length, 0);
      return { expired, released, releasePending };
    },

    /**
     * Da por pagado un pedido que Stripe ya ha cobrado (paymentIntent succeeded, ya comprobado por
     * payment.service.js). Una transacción que empieza bloqueando el pedido: si /confirm y el webhook
     * llegan a la vez, van uno detrás de otro y el segundo ve que ya está pagado.
     *
     *   paid                 no hace nada (idempotente)
     *   pending              confirm en la API (held → booked)
     *   expired o cancelled  pagó tarde: confirm con late (la API reserva otra vez si caben). Si no
     *                        caben (SEATS_GONE), lanza LatePaymentWithoutSeats, no se guarda nada y
     *                        payment.service.js reembolsa
     * Después: entradas valid, pago paid, pedido paid con stockState confirmed.
     *
     * confirm es idempotente en la API: si la transacción se repite (o la respuesta se perdió), se
     * pide otra vez y devuelve lo mismo. Si la API no responde, lanza 503 y no se guarda nada: la web
     * lo reintenta, y el webhook también (Stripe repite el aviso).
     *
     * Con `record` (el webhook), marca el evento de Stripe como tratado en la misma transacción.
     * Devuelve el pedido pagado, con todo.
     */
    async markPaid(orderId, paymentIntent, { now = new Date(), record, requestId } = {}) {
      const paid = await withTransaction(async (session) => {
        if (record) await record(session);
        const order = await orderRepository.lock(orderId, { session });
        if (!order) throw orderNotFound();
        if (order.state === "paid" || order.state === "refunded") return order;

        const late = order.state !== "pending";
        try {
          await stockClient.confirm(String(orderId), { late }, { requestId });
        } catch (error) {
          if (error.code === "SEATS_GONE" || error.code === "RESERVATION_RELEASED") throw new LatePaymentWithoutSeats();
          throw error;
        }

        await ticketRepository.validate(orderId, { session });
        await paymentRepository.updateByOrder(
          orderId,
          { state: "paid", paidAt: now, stripePaymentIntentId: paymentIntent.id, stripeStatus: paymentIntent.status, lastError: null },
          { session }
        );
        return orderRepository.updateById(
          orderId,
          { state: "paid", paidAt: now, stockState: "confirmed", stockReleaseReason: null },
          { session }
        );
      });
      return withDetails(paid);
    },
  };
}
