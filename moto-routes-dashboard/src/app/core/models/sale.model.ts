/*
 * Las ventas, como las manda el servicio de pagos (/payments/admin/orders...). Los importes van
 * en céntimos (lo que se cobra) y las fechas en ISO 8601.
 */

export type OrderState = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded';
export type PaymentState = 'pending' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'refunded' | 'partially_refunded';
export type TicketState = 'pending_payment' | 'valid' | 'checked_in' | 'no_show' | 'cancelled' | 'refunded' | 'expired';
export type DocumentType = 'dni' | 'nie' | 'passport';

type Tone = 'success' | 'warning' | 'danger' | 'neutral' | 'info';

export const ORDER_STATES: Record<OrderState, { label: string; tone: Tone }> = {
  pending: { label: 'Sin pagar', tone: 'warning' },
  paid: { label: 'Pagado', tone: 'success' },
  refunded: { label: 'Reembolsado', tone: 'danger' },
  expired: { label: 'Caducado', tone: 'neutral' },
  cancelled: { label: 'Cancelado', tone: 'neutral' },
};

export const PAYMENT_STATES: Record<PaymentState, string> = {
  pending: 'Pendiente',
  processing: 'Procesando',
  paid: 'Cobrado',
  failed: 'Rechazado',
  cancelled: 'Cancelado',
  refunded: 'Reembolsado',
  partially_refunded: 'Reembolsado en parte',
};

export const TICKET_STATES: Record<TicketState, { label: string; tone: Tone }> = {
  pending_payment: { label: 'Sin pagar', tone: 'warning' },
  valid: { label: 'Válida', tone: 'success' },
  checked_in: { label: 'Ha entrado', tone: 'info' },
  no_show: { label: 'No vino', tone: 'neutral' },
  cancelled: { label: 'Cancelada', tone: 'neutral' },
  refunded: { label: 'Reembolsada', tone: 'danger' },
  expired: { label: 'Caducada', tone: 'neutral' },
};

export const DOCUMENT_TYPES: Record<DocumentType, string> = { dni: 'DNI', nie: 'NIE', passport: 'Pasaporte' };

export interface SaleItem {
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

export interface SaleRefund {
  refundId: string;
  amountCents: number;
  ticketIds: string[];
  reason: string | null;
  createdAt: string;
}

export interface SalePayment {
  state: PaymentState;
  amountCents: number;
  lastError: string | null;
  paidAt: string | null;
  refunds: SaleRefund[];
}

export interface SaleHolder {
  fullName: string;
  email: string;
  isBuyer: boolean;
  documentType: DocumentType | null;
  documentLast4: string | null;
}

export interface SaleTicket {
  _id: string;
  code: string;
  state: TicketState;
  orderItemId: string;
  departureId: string;
  startAt: string;
  endAt: string;
  priceCents: number;
  holder: SaleHolder | null;
  checkedInAt: string | null;
  checkInMethod: 'qr' | 'manual' | null;
  noShowAt: string | null;
}

/** Una fila del listado: el pedido con sus líneas y su pago */
export interface Sale {
  _id: string;
  code: string;
  state: OrderState;
  buyer: { name: string; email: string };
  totalCents: number;
  totalItems: number;
  currency: 'EUR';
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  refundedCents: number;
  createdAt: string;
  items: SaleItem[];
  payment: SalePayment | null;
}

export type TimelineEventType = 'created' | 'payment_failed' | 'paid' | 'expired' | 'cancelled' | 'refund' | 'check_in' | 'no_show';

export interface TimelineEvent {
  type: TimelineEventType;
  at: string;
  amountCents?: number;
  detail?: string;
  reason?: string | null;
  ticketCodes?: string[];
  ticketCode?: string;
  holder?: string | null;
  method?: 'qr' | 'manual' | null;
  automatic?: boolean;
}

/** El detalle: además, las entradas con su check-in y la línea de tiempo */
export interface SaleDetail extends Sale {
  userId: string;
  tickets: SaleTicket[];
  timeline: TimelineEvent[];
}

export interface SalesDay {
  date: string;
  orders: number;
  grossCents: number;
  refundedCents: number;
  netCents: number;
}

/** Las cifras de lo cobrado en un rango de días */
export interface SalesStats {
  from: string | null;
  to: string | null;
  orders: number;
  tickets: number;
  grossCents: number;
  refundedCents: number;
  netCents: number;
  averageCents: number;
  refundedOrders: number;
  byState: Record<OrderState, number>;
  byDay: SalesDay[];
}

/** Los filtros del listado, las cifras y el CSV. Días AAAA-MM-DD (de Madrid) */
export interface SalesFilters {
  state: OrderState | '';
  q: string;
  from: string;
  to: string;
}

export interface RefundInput {
  /** Sin ticketIds, todas las entradas que siguen válidas */
  ticketIds?: string[];
  reason: string;
}

/** 12345 céntimos son 123,45 € */
export const centsToEuros = (cents: number): number => cents / 100;
