/*
 * Lo que pinta la web de los pedidos, el pago y las reservas. Llegan del servicio de pagos (/payments,
 * su Swagger en /payments/docs) pasados por payments.adapter.ts. Un pedido nace del carrito con las plazas
 * apartadas 15 minutos; al pagarlo con Stripe sus reservas pasan a confirmed.
 */

/**
 *   pending    esperando el pago (plazas apartadas hasta expiresAt)
 *   paid       pagado: sus reservas están confirmadas
 *   expired    pasaron los 15 minutos sin pagar: las plazas volvieron a la salida
 *   cancelled  el rider lo canceló antes de pagar
 */
export type OrderState = 'pending' | 'paid' | 'expired' | 'cancelled';

/** El pago del pedido: processing = el banco aún lo confirma; refunded = cobrado tarde y devuelto */
export type PaymentState = 'pending' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'refunded';

export type BookingState = 'pending_payment' | 'confirmed' | 'completed' | 'expired' | 'cancelled';

/** Una línea del pedido: una copia de la línea del carrito, con el precio de ese momento */
export interface OrderItem {
  _id: string;
  departureId: string;
  experienceId: string;
  seats: number;
  unitPrice: number;
  subtotal: number;
  experienceTitle: string;
  experienceSlug: string;
  departureSku: string;
  startAt: string;
  endAt: string;
}

export interface OrderPayment {
  _id: string;
  state: PaymentState;
  provider: 'stripe';
  amountCents: number;
  currency: string;
  /** El motivo del último rechazo de Stripe ("Your card was declined.") */
  lastError: string | null;
  paidAt: string | null;
}

/** Una reserva del pedido: una por salida */
export interface OrderBooking {
  _id: string;
  code: string;
  departureId: string;
  experienceId: string;
  seats: number;
  unitPrice: number;
  totalPrice: number;
  state: BookingState;
}

export interface Order {
  _id: string;
  /** RTL-ORD-261209-4KX7P */
  code: string;
  state: OrderState;
  /** Euros */
  total: number;
  /** Lo mismo en céntimos: lo que cobra Stripe */
  totalCents: number;
  totalItems: number;
  currency: string;
  /** Hasta cuándo están apartadas las plazas */
  expiresAt: string;
  paidAt: string | null;
  expiredAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  items: OrderItem[];
  payment: OrderPayment | null;
  bookings: OrderBooking[];
}

/** Lo que necesita el formulario de pago de Stripe (POST /payments/orders/:orderId/intent) */
export interface PaymentIntentInfo {
  clientSecret: string;
  amountCents: number;
  currency: string;
  expiresAt: string;
}

/** Una de mis reservas (salen de GET /payments/orders/mine), con lo justo de su experiencia y su salida */
export interface MyBooking extends OrderBooking {
  orderId: string;
  confirmedAt: string | null;
  cancelledAt: string | null;
  createdAt: string;
  experience: { _id: string; title: string; slug: string } | null;
  departure: { _id: string; slug: string; sku: string; startAt: string; endAt: string; state: string } | null;
}
