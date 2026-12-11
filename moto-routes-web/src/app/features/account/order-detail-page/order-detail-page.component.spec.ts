import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { CHECKOUT_CLOCK } from '../../../core/checkout/checkout.store';
import { Order } from '../../../core/checkout/checkout.models';
import { OrderService } from '../../../core/checkout/order.service';
import { PaymentService } from '../../../core/checkout/payment.service';
import { StripeService } from '../../../core/checkout/stripe.service';
import { FakeStripeService, order, paidOrder } from '../../../core/checkout/testing/checkout.fixtures';
import { OrderDetailPageComponent } from './order-detail-page.component';

const NOW = new Date('2026-12-09T16:05:00.000Z').getTime();

describe('OrderDetailPageComponent', () => {
  let orders: jasmine.SpyObj<OrderService>;
  let payments: jasmine.SpyObj<PaymentService>;

  async function render(found: Order, query: Record<string, string> = {}) {
    orders = jasmine.createSpyObj<OrderService>('OrderService', ['find', 'cancel']);
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['intent', 'confirm']);
    orders.find.and.resolveTo(found);
    payments.intent.and.resolveTo({ clientSecret: 'pi_1_secret_x', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' });
    payments.confirm.and.resolveTo(paidOrder());
    TestBed.configureTestingModule({
      imports: [OrderDetailPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: OrderService, useValue: orders },
        { provide: PaymentService, useValue: payments },
        { provide: StripeService, useValue: new FakeStripeService() },
        { provide: CHECKOUT_CLOCK, useValue: () => NOW },
      ],
    });
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const fixture = TestBed.createComponent(OrderDetailPageComponent);
    fixture.componentRef.setInput('orderId', 'ord-1');
    for (const [name, value] of Object.entries(query)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { element: fixture.nativeElement as HTMLElement, navigate };
  }

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('pagado: el estado, las líneas y cada entrada con su titular y el documento enmascarado', async () => {
    const { element } = await render(paidOrder());
    expect(text(element.querySelector('.top'))).toContain('Pagado');
    expect(text(element)).toContain('Pirineo en moto');
    const tickets = element.querySelectorAll('.tickets li');
    expect(tickets.length).toBe(2);
    expect(text(tickets[0])).toContain('Marta Ruiz');
    expect(text(tickets[0])).toContain('DNI •••• 678Z');
    expect(text(tickets[1])).toContain('NIE •••• 567L');
    expect(element.querySelector('app-payment-form')).toBeNull();
  });

  it('pendiente: "Reanudar pago" con el formulario y cuánto queda', async () => {
    const { element } = await render(order());
    expect(element.querySelector('app-payment-form')).not.toBeNull();
    expect(text(element)).toContain('10 min');
    expect(element.querySelector('.cancel')).not.toBeNull();
  });

  it('la vuelta del banco: confirma el pago y quita los parámetros de la URL', async () => {
    const { element, navigate } = await render(order(), { payment_intent: 'pi_1', redirect_status: 'succeeded' });
    expect(payments.confirm).toHaveBeenCalledWith('ord-1');
    expect(navigate).toHaveBeenCalledWith(['/mi-cuenta/compras', 'ord-1'], { replaceUrl: true });
    expect(text(element.querySelector('.form-ok'))).toContain('Mis entradas');
  });
});
