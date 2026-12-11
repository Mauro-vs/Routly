import { toEuros } from "../utils/codes.js";

/*
 * Lo que ve la web de un pedido. Los importes en céntimos (lo que se guarda y se cobra) y, para
 * enseñarlos, en euros. De las entradas, el titular con el tipo y los 4 últimos de su documento (el
 * número no se guarda y la huella no sale nunca).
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

/** El titular como se enseña: nombre, correo y, del documento, el tipo y los 4 últimos (la huella nunca) */
export const presentHolder = (holder) =>
  holder
    ? {
        fullName: holder.fullName,
        email: holder.email,
        isBuyer: holder.isBuyer === true,
        documentType: holder.documentType ?? null,
        documentLast4: holder.documentLast4 ?? null,
      }
    : null;

const presentTicket = (ticket) => ({
  _id: ticket._id,
  code: ticket.code,
  state: ticket.state,
  orderItemId: ticket.orderItemId,
  departureId: ticket.departureId,
  startAt: ticket.startAt,
  endAt: ticket.endAt,
  priceCents: ticket.priceCents,
  holder: presentHolder(ticket.holder),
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
