import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { CHECKOUT_CLOCK } from '../../../core/checkout/checkout.store';
import { Order } from '../../../core/checkout/checkout.models';
import { OrderService } from '../../../core/checkout/order.service';
import { PaymentService } from '../../../core/checkout/payment.service';
import { StripeService } from '../../../core/checkout/stripe.service';
import { FakeStripeService, order, paidOrder } from '../../../core/checkout/testing/checkout.fixtures';
import { CheckoutPageComponent } from './checkout-page.component';

const NOW = new Date('2026-12-09T16:05:00.000Z').getTime();

describe('CheckoutPageComponent', () => {
  let orders: jasmine.SpyObj<OrderService>;
  let payments: jasmine.SpyObj<PaymentService>;

  async function render(found: Order | HttpErrorResponse, query: Record<string, string> = {}) {
    orders = jasmine.createSpyObj<OrderService>('OrderService', ['find', 'cancel']);
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['intent', 'confirm']);
    if (found instanceof HttpErrorResponse) orders.find.and.rejectWith(found);
    else orders.find.and.resolveTo(found);
    payments.intent.and.resolveTo({ clientSecret: 'pi_1_secret_x', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' });
    payments.confirm.and.resolveTo(paidOrder());
    TestBed.configureTestingModule({
      imports: [CheckoutPageComponent],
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
    const fixture = TestBed.createComponent(CheckoutPageComponent);
    fixture.componentRef.setInput('orderId', 'ord-1');
    for (const [name, value] of Object.entries(query)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
    return { element: fixture.nativeElement as HTMLElement, navigate, fixture };
  }

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('pendiente: el resumen con la cuenta atrás, el formulario de pago y cancelar', async () => {
    const { element } = await render(order());
    expect(element.querySelector('app-payment-form')).not.toBeNull();
    expect(text(element.querySelector('[role="timer"]'))).toBe('10:00');
    expect(element.querySelector('.cancel')).not.toBeNull();
    expect(text(element.querySelector('app-order-summary'))).toContain('Pirineo en moto');
  });

  it('pagado: la confirmación con el código y el enlace a Mis reservas', async () => {
    const { element } = await render(paidOrder());
    expect(text(element)).toContain('¡Reserva confirmada!');
    expect(text(element)).toContain('RTL-BKG-261209-9QW2M');
    expect(element.querySelector('a[href="/mi-cuenta"]')).not.toBeNull();
    expect(element.querySelector('app-payment-form')).toBeNull();
    expect(element.querySelector('[role="timer"]')).toBeNull();
  });

  it('caducado: el aviso y elegir otra salida, sin formulario', async () => {
    const { element } = await render(order({ state: 'expired' }));
    expect(text(element)).toContain('Se acabó el tiempo');
    expect(element.querySelector('a[href="/experiencias"]')).not.toBeNull();
    expect(element.querySelector('app-payment-form')).toBeNull();
    expect(element.querySelector('.cancel')).toBeNull();
  });

  it('vuelta del banco: confirma solo y limpia la URL', async () => {
    const { element, navigate } = await render(order(), { payment_intent: 'pi_1', redirect_status: 'succeeded' });
    expect(payments.confirm).toHaveBeenCalledOnceWith('ord-1');
    expect(text(element)).toContain('¡Reserva confirmada!');
    expect(navigate).toHaveBeenCalledWith(['/reserva', 'ord-1'], { replaceUrl: true });
  });

  it('un pedido que no se puede leer: el motivo y volver al carrito', async () => {
    const { element } = await render(new HttpErrorResponse({ status: 404, error: { code: 'ORDER_NOT_FOUND' } }));
    expect(text(element.querySelector('[role="alert"]'))).toContain('No encontramos ese pedido');
    expect(element.querySelector('a[href="/carrito"]')).not.toBeNull();
  });
});
