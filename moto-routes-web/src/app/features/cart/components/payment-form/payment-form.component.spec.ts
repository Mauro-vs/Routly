import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { StripeService } from '../../../../core/checkout/stripe.service';
import { FakeStripeService } from '../../../../core/checkout/testing/checkout.fixtures';
import { PaymentFormComponent } from './payment-form.component';

describe('PaymentFormComponent', () => {
  let stripe: FakeStripeService;

  async function render(paying = false) {
    stripe = new FakeStripeService();
    TestBed.configureTestingModule({
      imports: [PaymentFormComponent],
      providers: [provideZonelessChangeDetection(), { provide: StripeService, useValue: stripe }],
    });
    const fixture = TestBed.createComponent(PaymentFormComponent);
    fixture.componentRef.setInput('clientSecret', 'pi_1_secret_x');
    fixture.componentRef.setInput('amount', 240);
    fixture.componentRef.setInput('paying', paying);
    fixture.detectChanges();
    await fixture.whenStable();
    await new Promise((resolve) => setTimeout(resolve));
    return fixture;
  }

  const button = (element: HTMLElement) => element.querySelector<HTMLButtonElement>('button[type="submit"]')!;

  it('monta el Payment Element con el clientSecret y el aspecto del tema', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    expect(stripe.elementsCalls[0].clientSecret).toBe('pi_1_secret_x');
    expect(stripe.elementsCalls[0].appearance?.variables?.colorPrimary).toBeTruthy();
    expect(stripe.fakeElements.created).toEqual(['payment']);
    expect(stripe.fakeElements.element.mountedIn).toBe(element.querySelector<HTMLElement>('.slot'));
    // Hasta que Stripe dice ready, no se puede pagar
    expect(button(element).disabled).toBeTrue();
    expect(button(element).textContent).toContain('Pagar 240');
  });

  it('listo: "Pagar" emite pay con los Elements', async () => {
    const fixture = await render();
    let paid: unknown = null;
    fixture.componentInstance.pay.subscribe((elements) => (paid = elements));
    stripe.fakeElements.element.emit('ready');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    expect(button(element).disabled).toBeFalse();
    button(element).click();
    expect(paid).toBe(stripe.fakeElements);
  });

  it('pagando: desactivado y lo dice; al salir se desmonta', async () => {
    const fixture = await render(true);
    stripe.fakeElements.element.emit('ready');
    fixture.detectChanges();
    expect(button(fixture.nativeElement).disabled).toBeTrue();
    expect(button(fixture.nativeElement).textContent).toContain('Pagando');
    fixture.destroy();
    expect(stripe.fakeElements.element.destroyed).toBeTrue();
  });
});
