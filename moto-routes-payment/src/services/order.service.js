import { orderRepository } from "../repositories/order.repository.js";
import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { conflict, notFound, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { presentOrder } from "./order.presenter.js";

/*
 * Los pedidos después del checkout: leerlos, cancelarlos y el barrido de los que caducan.
 *
 * Cerrar un pedido sin pagar (caducado o cancelado) es en dos tiempos, para no perder nunca una
 * liberación de plazas:
 *   1. una transacción: pedido expired/cancelled, entradas igual, pago cancelled y
 *      stockState = release_pending (con su motivo)
 *   2. fuera: release en la API; si responde, stockState = released. Si no, se queda en
 *      release_pending y el barrido lo reintenta cada minuto (release es idempotente en la API)
 */

const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");
const orderNotPending = () => withCode(conflict("Order is not pending"), "ORDER_NOT_PENDING");

const isAdmin = (user) => user.role === "admin";

export function createOrderService({ stockClient }) {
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

  // El paso 2: suelta las plazas en la API. true si respondió
  async function releaseStock(orderId, reason, { requestId } = {}) {
    try {
      await stockClient.release(String(orderId), { reason }, { requestId });
    } catch (error) {
      console.error(`[${requestId ?? "-"}] Releasing the seats of order ${orderId} failed (${error.message}): retry in the next sweep`);
      return false;
    }
    await orderRepository.setStockState(orderId, "release_pending", "released");
    return true;
  }

  return {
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
      return withDetails(await orderRepository.findById(id));
    },

    /**
     * El barrido (server.js, cada minuto; y POST /payments/admin/orders/expire). Primero reintenta
     * las liberaciones pendientes de antes y luego caduca los pending con el plazo pasado.
     * Devuelve { expired, released, releasePending }.
     */
    async sweep(now = new Date()) {
      let released = 0;
      for (const order of await orderRepository.findReleasePending()) {
        if (await releaseStock(order._id, order.stockReleaseReason ?? "expired")) released++;
      }
      let expired = 0;
      for (const id of await orderRepository.findExpiredIds(now)) {
        if (!(await close(id, "expired", now))) continue;
        expired++;
        if (await releaseStock(id, "expired")) released++;
      }
      const releasePending = (await orderRepository.findReleasePending()).length;
      return { expired, released, releasePending };
    },
  };
}
