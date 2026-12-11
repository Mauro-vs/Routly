import { OrderState, PaymentState, TicketState } from '../../core/checkout/checkout.models';

/** Los estados en español, con el color de su placa (.badge .ok/.warn/.bad) */
export const ORDER_STATE: Readonly<Record<OrderState, { label: string; tone: string }>> = {
  pending: { label: 'Pendiente de pago', tone: 'warn' },
  paid: { label: 'Pagado', tone: 'ok' },
  expired: { label: 'Caducado', tone: '' },
  cancelled: { label: 'Cancelado', tone: '' },
  refunded: { label: 'Devuelto', tone: 'bad' },
};

export const PAYMENT_STATE: Readonly<Record<PaymentState, string>> = {
  pending: 'Sin pagar',
  processing: 'El banco lo está confirmando',
  paid: 'Pagado',
  failed: 'Rechazado',
  cancelled: 'Cancelado',
  refunded: 'Devuelto',
  partially_refunded: 'Devuelto en parte',
};

export const TICKET_STATE: Readonly<Record<TicketState, { label: string; tone: string }>> = {
  pending_payment: { label: 'Sin pagar', tone: 'warn' },
  valid: { label: 'Válida', tone: 'ok' },
  checked_in: { label: 'Usada', tone: '' },
  no_show: { label: 'No asistió', tone: '' },
  cancelled: { label: 'Cancelada', tone: '' },
  expired: { label: 'Caducada', tone: '' },
  refunded: { label: 'Devuelta', tone: 'bad' },
};
