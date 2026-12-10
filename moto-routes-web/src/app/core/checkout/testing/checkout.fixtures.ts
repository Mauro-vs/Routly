import type { Appearance, StripeElements } from '@stripe/stripe-js';

import { Order } from '../checkout.models';
import { PaymentsOrder } from '../payments.adapter';
import { StripePayResult } from '../stripe.service';

/** Un pedido como lo manda la API, con lo que haga falta cambiado. */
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
    createdAt: '2026-12-09T16:00:00.000Z',
    items: [
      {
        _id: 'item-1',
        departureId: 'dep-1',
        experienceId: 'exp-1',
        seats: 2,
        unitPrice: 120,
        subtotal: 240,
        experienceTitle: 'Pirineo en moto',
        experienceSlug: 'pirineo-en-moto',
        departureSku: 'RTL-DEP-261108-7QX2M',
        startAt: '2026-12-13T07:00:00.000Z',
        endAt: '2026-12-13T15:00:00.000Z',
      },
    ],
    payment: { _id: 'pay-1', state: 'pending', provider: 'stripe', amountCents: 24000, currency: 'EUR', lastError: null, paidAt: null },
    bookings: [{ _id: 'bkg-1', code: 'RTL-BKG-261209-9QW2M', departureId: 'dep-1', experienceId: 'exp-1', seats: 2, unitPrice: 120, totalPrice: 240, state: 'pending_payment' }],
    ...overrides,
  };
}

/** El mismo pedido ya pagado */
export const paidOrder = (overrides: Partial<Order> = {}): Order =>
  order({
    state: 'paid',
    paidAt: '2026-12-09T16:04:00.000Z',
    payment: { _id: 'pay-1', state: 'paid', provider: 'stripe', amountCents: 24000, currency: 'EUR', lastError: null, paidAt: '2026-12-09T16:04:00.000Z' },
    bookings: [{ _id: 'bkg-1', code: 'RTL-BKG-261209-9QW2M', departureId: 'dep-1', experienceId: 'exp-1', seats: 2, unitPrice: 120, totalPrice: 240, state: 'confirmed' }],
    ...overrides,
  });

/** Un pedido como lo manda el servicio de pagos (/payments): céntimos en las líneas y entradas */
export function paymentsOrder(overrides: Partial<PaymentsOrder> = {}): PaymentsOrder {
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
        departureSku: 'RTL-DEP-261108-7QX2M',
        startAt: '2026-12-13T07:00:00.000Z',
        endAt: '2026-12-13T15:00:00.000Z',
      },
    ],
    payment: { state: 'pending', amountCents: 24000, lastError: null, paidAt: null },
    tickets: [
      { _id: 'tkt-1', code: 'RTL-TKT-261209-AB12C', state: 'pending_payment', orderItemId: 'item-1', departureId: 'dep-1', priceCents: 12000 },
      { _id: 'tkt-2', code: 'RTL-TKT-261209-CD34E', state: 'pending_payment', orderItemId: 'item-1', departureId: 'dep-1', priceCents: 12000 },
    ],
    ...overrides,
  };
}

/**
 * Un StripeService falso: nunca carga el script de Stripe. confirmPayment devuelve, por orden, lo
 * que haya en results (o éxito) y cuenta las llamadas.
 */
export class FakeStripeService {
  calls = 0;
  /** Lo que ha pedido el formulario: el clientSecret, el aspecto y el Payment Element montado */
  readonly elementsCalls: { clientSecret: string; appearance?: Appearance }[] = [];
  readonly fakeElements = new FakeElements();
  results: StripePayResult[] = [];
  /** Para probar el doble clic: confirmPayment no termina hasta llamar a release() */
  hold = false;
  private release_: (() => void) | null = null;

  async confirmPayment(_elements: StripeElements, _returnUrl: string): Promise<StripePayResult> {
    this.calls++;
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
