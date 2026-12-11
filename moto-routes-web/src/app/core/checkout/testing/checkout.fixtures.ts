import type { Appearance, StripeElements } from '@stripe/stripe-js';

import { Order, OrderTicket, Ticket } from '../checkout.models';
import { StripePayResult } from '../stripe.service';

const TICKET: OrderTicket = {
  _id: 'tkt-1',
  code: 'RTL-TKT-261209-AB12C',
  state: 'pending_payment',
  orderItemId: 'item-1',
  departureId: 'dep-1',
  startAt: '2026-12-13T07:00:00.000Z',
  endAt: '2026-12-13T15:00:00.000Z',
  priceCents: 12000,
  holder: { fullName: 'Marta Ruiz', email: 'marta@routly.dev', isBuyer: true, documentType: 'dni', documentLast4: '678Z' },
};

/** Un pedido como lo manda el servicio de pagos (/payments), con lo que haga falta cambiado. */
export function order(overrides: Partial<Order> = {}): Order {
  return {
    _id: 'ord-1',
    code: 'RTL-ORD-261209-4KX7P',
    state: 'pending',
    total: 240,
    totalCents: 24000,
    totalItems: 2,
    currency: 'EUR',
    expiresAt: '2026-12-09T16:15:00.000Z',
    paidAt: null,
    expiredAt: null,
    cancelledAt: null,
    refundedCents: 0,
    createdAt: '2026-12-09T16:00:00.000Z',
    items: [
      {
        _id: 'item-1',
        departureId: 'dep-1',
        experienceId: 'exp-1',
        seats: 2,
        unitPriceCents: 12000,
        subtotalCents: 24000,
        experienceTitle: 'Pirineo en moto',
        experienceSlug: 'pirineo-en-moto',
        coverImage: null,
        departureSku: 'RTL-DEP-261108-7QX2M',
        startAt: '2026-12-13T07:00:00.000Z',
        endAt: '2026-12-13T15:00:00.000Z',
      },
    ],
    payment: { state: 'pending', amountCents: 24000, lastError: null, paidAt: null },
    tickets: [
      TICKET,
      { ...TICKET, _id: 'tkt-2', code: 'RTL-TKT-261209-CD34E', holder: { fullName: 'Luis Pardo', email: 'luis@example.com', isBuyer: false, documentType: 'nie', documentLast4: '567L' } },
    ],
    ...overrides,
  };
}

/** El mismo pedido ya pagado */
export const paidOrder = (overrides: Partial<Order> = {}): Order =>
  order({
    state: 'paid',
    paidAt: '2026-12-09T16:04:00.000Z',
    payment: { state: 'paid', amountCents: 24000, lastError: null, paidAt: '2026-12-09T16:04:00.000Z' },
    tickets: order().tickets!.map((ticket) => ({ ...ticket, state: 'valid' })),
    ...overrides,
  });

/** Una de mis entradas (GET /payments/tickets/:id) */
export function ticket(overrides: Partial<Ticket> = {}): Ticket {
  return {
    _id: 'tkt-1',
    code: 'RTL-TKT-261209-AB12C',
    state: 'valid',
    orderId: 'ord-1',
    departureId: 'dep-1',
    experienceId: 'exp-1',
    startAt: '2026-12-13T07:00:00.000Z',
    endAt: '2026-12-13T15:00:00.000Z',
    priceCents: 12000,
    holder: TICKET.holder,
    qrVersion: 1,
    boughtByMe: true,
    checkedInAt: null,
    experience: { title: 'Pirineo en moto', slug: 'pirineo-en-moto', coverImage: null, departureSku: 'RTL-DEP-261108-7QX2M' },
    qrToken: 'eyJhbGciOiJFZERTQSJ9.eyJ0aWQiOiJ0a3QtMSJ9.firma',
    ...overrides,
  };
}

/**
 * Un StripeService falso: nunca carga el script de Stripe. confirmPayment devuelve, por orden, lo
 * que haya en results (o éxito) y cuenta las llamadas.
 */
export class FakeStripeService {
  calls = 0;
  /** A dónde vuelve el banco (return_url) en la última llamada */
  returnUrl: string | null = null;
  /** Lo que ha pedido el formulario: el clientSecret, el aspecto y el Payment Element montado */
  readonly elementsCalls: { clientSecret: string; appearance?: Appearance }[] = [];
  readonly fakeElements = new FakeElements();
  results: StripePayResult[] = [];
  /** Para probar el doble clic: confirmPayment no termina hasta llamar a release() */
  hold = false;
  private release_: (() => void) | null = null;

  async confirmPayment(_elements: StripeElements, returnUrl: string): Promise<StripePayResult> {
    this.calls++;
    this.returnUrl = returnUrl;
    if (this.hold) await new Promise<void>((resolve) => (this.release_ = resolve));
    return this.results.shift() ?? {};
  }

  async elements(clientSecret: string, appearance?: Appearance): Promise<StripeElements> {
    this.elementsCalls.push({ clientSecret, appearance });
    return this.fakeElements as unknown as StripeElements;
  }

  release(): void {
    this.release_?.();
  }
}

/** El Payment Element falso: guarda dónde se monta y deja lanzar su evento ready */
export class FakePaymentElement {
  mountedIn: HTMLElement | null = null;
  destroyed = false;
  private handlers = new Map<string, () => void>();
  mount(target: HTMLElement): void {
    this.mountedIn = target;
  }
  on(event: string, handler: () => void): this {
    this.handlers.set(event, handler);
    return this;
  }
  emit(event: string): void {
    this.handlers.get(event)?.();
  }
  destroy(): void {
    this.destroyed = true;
  }
}

export class FakeElements {
  readonly element = new FakePaymentElement();
  created: string[] = [];
  updates: unknown[] = [];
  create(type: string): FakePaymentElement {
    this.created.push(type);
    return this.element;
  }
  update(options: unknown): void {
    this.updates.push(options);
  }
}

/** Unos Elements cualquiera: el falso no los mira */
export const FAKE_ELEMENTS = {} as StripeElements;
