import { toEuros } from "../utils/codes.js";

/*
 * Lo que ve la web de un pedido. Los importes en céntimos (lo que se guarda y se cobra) y, para
 * enseñarlos, en euros. De las entradas, en esta fase, solo el titular visible (nada de documento:
 * llega en la fase 6 y nunca sale entero).
 */

const presentItem = (item) => ({
  _id: item._id,
  departureId: item.departureId,
  experienceId: item.experienceId,
  seats: item.seats,
  unitPriceCents: item.unitPriceCents,
  subtotalCents: item.subtotalCents,
  experienceTitle: item.experienceTitle,
  experienceSlug: item.experienceSlug,
  coverImage: item.coverImage ?? null,
  departureSku: item.departureSku,
  startAt: item.startAt,
  endAt: item.endAt,
});

const presentTicket = (ticket) => ({
  _id: ticket._id,
  code: ticket.code,
  state: ticket.state,
  orderItemId: ticket.orderItemId,
  departureId: ticket.departureId,
  startAt: ticket.startAt,
  endAt: ticket.endAt,
  priceCents: ticket.priceCents,
  holder: ticket.holder ? { fullName: ticket.holder.fullName, email: ticket.holder.email, isBuyer: ticket.holder.isBuyer === true } : null,
});

const byStartAndCode = (a, b) => new Date(a.startAt) - new Date(b.startAt) || a.code.localeCompare(b.code);

/** El pedido con sus líneas, su pago y (si se pasan) sus entradas. */
export function presentOrder(order, { items = [], payment = null, tickets } = {}) {
  return {
    _id: order._id,
    code: order.code,
    state: order.state,
    stockState: order.stockState,
    buyer: { name: order.buyer.name, email: order.buyer.email },
    totalCents: order.totalCents,
    total: toEuros(order.totalCents),
    totalItems: order.totalItems,
    currency: order.currency,
    expiresAt: order.expiresAt,
    paidAt: order.paidAt ?? null,
    expiredAt: order.expiredAt ?? null,
    cancelledAt: order.cancelledAt ?? null,
    refundedCents: order.refundedCents ?? 0,
    createdAt: order.createdAt,
    items: items.map(presentItem),
    payment: payment
      ? {
          state: payment.state,
          amountCents: payment.amountCents,
          // El motivo del último rechazo de Stripe ("Your card was declined.")
          lastError: payment.lastError ?? null,
          paidAt: payment.paidAt ?? null,
          refunds: (payment.refunds ?? []).map((refund) => ({
            refundId: refund.refundId,
            amountCents: refund.amountCents,
            ticketIds: refund.ticketIds,
            reason: refund.reason ?? null,
            createdAt: refund.createdAt,
          })),
        }
      : null,
    // Siempre en el mismo orden (por salida y código): igual al crearlo que al leerlo después
    ...(tickets && { tickets: [...tickets].sort(byStartAndCode).map(presentTicket) }),
  };
}
