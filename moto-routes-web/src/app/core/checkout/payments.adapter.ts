import { BookingState, MyBooking, Order, OrderBooking, OrderItem, OrderState, PaymentState } from './checkout.models';

/*
 * Lo que devuelve el servicio de pagos (/payments, moto-routes-payment) pasado a lo que ya pinta la
 * web (checkout.models.ts). Los importes de las líneas llegan en céntimos y las reservas de antes son
 * ahora entradas (tickets, una por plaza). Hasta que la web se rehaga con entradas nominales (fase 8),
 * cada entrada se enseña como una reserva de una plaza, y "Mis reservas" sale de mis compras.
 */

type TicketState = 'pending_payment' | 'valid' | 'checked_in' | 'no_show' | 'cancelled' | 'refunded' | 'expired';

export interface PaymentsOrderItem {
  _id: string;
  departureId: string;
  experienceId: string;
  seats: number;
  unitPriceCents: number;
  subtotalCents: number;
  experienceTitle: string;
  experienceSlug: string;
  departureSku: string;
  startAt: string;
  endAt: string;
}

export interface PaymentsTicket {
  _id: string;
  code: string;
  state: TicketState;
  orderItemId: string;
  departureId: string;
  priceCents: number;
}

export interface PaymentsOrder {
  _id: string;
  code: string;
  state: OrderState | 'refunded';
  total: number;
  totalCents: number;
  totalItems: number;
  currency: string;
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  items: PaymentsOrderItem[];
  payment: { state: PaymentState | 'partially_refunded'; amountCents: number; lastError: string | null; paidAt: string | null } | null;
  tickets?: PaymentsTicket[];
}

const TICKET_TO_BOOKING: Record<TicketState, BookingState> = {
  pending_payment: 'pending_payment',
  valid: 'confirmed',
  checked_in: 'completed',
  no_show: 'completed',
  cancelled: 'cancelled',
  refunded: 'cancelled',
  expired: 'expired',
};

const ORDER_TO_BOOKING: Record<PaymentsOrder['state'], BookingState> = {
  pending: 'pending_payment',
  paid: 'confirmed',
  expired: 'expired',
  cancelled: 'cancelled',
  refunded: 'cancelled',
};

const euros = (cents: number) => cents / 100;

function toItem(item: PaymentsOrderItem): OrderItem {
  return {
    _id: item._id,
    departureId: item.departureId,
    experienceId: item.experienceId,
    seats: item.seats,
    unitPrice: euros(item.unitPriceCents),
    subtotal: euros(item.subtotalCents),
    experienceTitle: item.experienceTitle,
    experienceSlug: item.experienceSlug,
    departureSku: item.departureSku,
    startAt: item.startAt,
    endAt: item.endAt,
  };
}

/** Un pedido de /payments como lo pinta la web. */
export function toOrder(raw: PaymentsOrder): Order {
  const items = raw.items.map(toItem);
  const bookings: OrderBooking[] = (raw.tickets ?? []).map((ticket) => ({
    _id: ticket._id,
    code: ticket.code,
    departureId: ticket.departureId,
    experienceId: raw.items.find((item) => item._id === ticket.orderItemId)?.experienceId ?? '',
    seats: 1,
    unitPrice: euros(ticket.priceCents),
    totalPrice: euros(ticket.priceCents),
    state: TICKET_TO_BOOKING[ticket.state],
  }));
  return {
    _id: raw._id,
    code: raw.code,
    // Un pedido reembolsado se ve como pagado: su pago dice refunded
    state: raw.state === 'refunded' ? 'paid' : raw.state,
    total: raw.total,
    totalCents: raw.totalCents,
    totalItems: raw.totalItems,
    currency: raw.currency,
    expiresAt: raw.expiresAt,
    paidAt: raw.paidAt,
    expiredAt: raw.expiredAt,
    cancelledAt: raw.cancelledAt,
    createdAt: raw.createdAt,
    items,
    payment: raw.payment
      ? {
          _id: raw._id,
          state: raw.payment.state === 'partially_refunded' ? 'paid' : raw.payment.state,
          provider: 'stripe',
          amountCents: raw.payment.amountCents,
          currency: raw.currency,
          lastError: raw.payment.lastError,
          paidAt: raw.payment.paidAt,
        }
      : null,
    bookings,
  };
}

/**
 * "Mis reservas" sacadas de mis compras: una por línea (salida) de cada pedido, de la salida más
 * próxima a la más lejana, como las daba antes /api/profile/me/bookings.
 */
export function toMyBookings(orders: PaymentsOrder[]): MyBooking[] {
  return orders
    .flatMap((order) =>
      order.items.map(
        (item): MyBooking => ({
          _id: item._id,
          code: order.code,
          orderId: order._id,
          departureId: item.departureId,
          experienceId: item.experienceId,
          seats: item.seats,
          unitPrice: euros(item.unitPriceCents),
          totalPrice: euros(item.subtotalCents),
          state: ORDER_TO_BOOKING[order.state],
          confirmedAt: order.paidAt,
          cancelledAt: order.cancelledAt ?? order.expiredAt,
          createdAt: order.createdAt,
          experience: { _id: item.experienceId, title: item.experienceTitle, slug: item.experienceSlug },
          departure: { _id: item.departureId, slug: '', sku: item.departureSku, startAt: item.startAt, endAt: item.endAt, state: '' },
        }),
      ),
    )
    .sort((a, b) => new Date(a.departure!.startAt).getTime() - new Date(b.departure!.startAt).getTime());
}
