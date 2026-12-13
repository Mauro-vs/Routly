import { ShopImage } from '../api/shop.models';

/*
 * Lo que pinta la web de los pedidos, el pago y las entradas, tal cual lo devuelve el servicio de
 * pagos (/payments, su Swagger en /payments/docs). Los importes van en céntimos (como los guarda
 * pagos y los cobra Stripe); para enseñarlos, formatCents. Un pedido nace del carrito con las plazas
 * apartadas 15 minutos y una entrada por plaza, cada una con su titular; al pagarlo, las entradas
 * pasan a valid y tienen QR.
 */

/**
 *   pending    esperando el pago (plazas apartadas hasta expiresAt)
 *   paid       pagado: sus entradas valen
 *   expired    pasaron los 15 minutos sin pagar: las plazas volvieron a la salida
 *   cancelled  el rider lo canceló antes de pagar
 *   refunded   el admin lo devolvió entero
 */
export type OrderState = 'pending' | 'paid' | 'expired' | 'cancelled' | 'refunded';

/** El pago del pedido: processing = el banco aún lo confirma; refunded = devuelto (entero o tarde) */
export type PaymentState = 'pending' | 'processing' | 'paid' | 'failed' | 'cancelled' | 'refunded' | 'partially_refunded';

/**
 *   pending_payment  el pedido aún no está pagado
 *   valid            pagada: tiene QR
 *   checked_in       ya entró (el guía la escaneó)
 *   no_show          la salida terminó y no vino
 *   cancelled, expired  el pedido no se pagó
 *   refunded         devuelta
 */
export type TicketState = 'pending_payment' | 'valid' | 'checked_in' | 'no_show' | 'cancelled' | 'expired' | 'refunded';

export type DocumentType = 'dni' | 'nie' | 'passport';

/** El titular de una entrada: del documento, solo el tipo y los 4 últimos */
export interface TicketHolder {
  fullName: string;
  email: string;
  /** Es quien compró (o un titular con su mismo correo) */
  isBuyer: boolean;
  documentType: DocumentType | null;
  documentLast4: string | null;
}

/** Una línea del pedido: una copia de la línea del carrito, con el precio de ese momento */
export interface OrderItem {
  _id: string;
  departureId: string;
  experienceId: string;
  seats: number;
  unitPriceCents: number;
  subtotalCents: number;
  experienceTitle: string;
  experienceSlug: string;
  coverImage: Pick<ShopImage, 'url' | 'alt'> | null;
  departureSku: string;
  startAt: string;
  endAt: string;
}

export interface OrderPayment {
  state: PaymentState;
  amountCents: number;
  /** El motivo del último rechazo de Stripe ("Your card was declined.") */
  lastError: string | null;
  paidAt: string | null;
}

/** Una entrada del pedido: una por plaza */
export interface OrderTicket {
  _id: string;
  code: string;
  state: TicketState;
  orderItemId: string;
  departureId: string;
  startAt: string;
  endAt: string;
  priceCents: number;
  holder: TicketHolder | null;
}

export interface Order {
  _id: string;
  /** RTL-ORD-261209-4KX7P */
  code: string;
  state: OrderState;
  /** Euros (para el expectedTotal y lo que ve el rider) */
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
  refundedCents: number;
  createdAt: string;
  items: OrderItem[];
  payment: OrderPayment | null;
  /** Solo en el detalle (en "Mis compras" no vienen) */
  tickets?: OrderTicket[];
}

/** Lo que necesita el formulario de pago de Stripe (POST /payments/orders/:orderId/intent) */
export interface PaymentIntentInfo {
  clientSecret: string;
  amountCents: number;
  currency: string;
  expiresAt: string;
}

/**
 * El titular que se manda en el checkout y al cambiarlo:
 *   { useProfile: true }   "Soy yo": los datos de mi perfil (los pone la API, el documento nunca pasa por aquí)
 *   escrito a mano         nombre, correo y, si se pide, el documento (se manda una vez y no se guarda)
 */
export type HolderInput =
  | { useProfile: true }
  | { fullName: string; email: string; documentType?: DocumentType; documentNumber?: string };

/** Los titulares del checkout: uno por plaza de cada salida */
export interface CheckoutHolders {
  departureId: string;
  tickets: HolderInput[];
}

/** Una entrada en "Mis entradas" (GET /payments/tickets/mine y /:id) */
export interface Ticket {
  _id: string;
  code: string;
  state: TicketState;
  orderId: string;
  departureId: string;
  experienceId: string;
  startAt: string;
  endAt: string;
  priceCents: number;
  holder: TicketHolder | null;
  /** Sube al cambiar de titular: los QR anteriores dejan de valer */
  qrVersion: number;
  /** La compré yo (si no, solo está a mi nombre): solo quien compra cambia el titular */
  boughtByMe: boolean;
  checkedInAt: string | null;
  experience: {
    title: string;
    slug: string;
    coverImage: Pick<ShopImage, 'url' | 'alt'> | null;
    /** Dónde se queda, como estaba al comprarla; null en las de antes de guardarlo */
    meetingPoint?: string | null;
    departureSku: string;
  } | null;
  /** El QR firmado (JWS): solo si la entrada es valid */
  qrToken: string | null;
}
