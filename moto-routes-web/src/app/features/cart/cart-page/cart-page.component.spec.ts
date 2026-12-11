import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { CHECKOUT_KEY_STORAGE } from '../../../core/cart/cart.store';
import { cart, cartItem } from '../../../core/cart/testing/cart.fixtures';
import { CHECKOUT_CLOCK } from '../../../core/checkout/checkout.store';
import { OrderService } from '../../../core/checkout/order.service';
import { PaymentService } from '../../../core/checkout/payment.service';
import { StripeService } from '../../../core/checkout/stripe.service';
import { FakeStripeService, order } from '../../../core/checkout/testing/checkout.fixtures';
import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { CartPageComponent } from './cart-page.component';

const NOW = new Date('2026-12-09T16:05:00.000Z').getTime();
const settle = () => new Promise((resolve) => setTimeout(resolve));

describe('CartPageComponent', () => {
  let http: HttpTestingController;
  let navigate: jasmine.Spy;

  // El carrito en el paso que diga la URL; respond contesta a lo que pida al entrar
  async function render(query: Record<string, string>, respond: (http: HttpTestingController) => void, providers: unknown[] = []) {
    TestBed.configureTestingModule({
      imports: [CartPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: StripeService, useValue: new FakeStripeService() },
        { provide: CHECKOUT_CLOCK, useValue: () => NOW },
        ...(providers as never[]),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const fixture = TestBed.createComponent(CartPageComponent);
    for (const [name, value] of Object.entries(query)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    respond(http);
    await refresh(fixture);
    return fixture;
  }

  async function refresh(fixture: ComponentFixture<CartPageComponent>): Promise<void> {
    await settle();
    fixture.detectChanges();
    await fixture.whenStable();
    fixture.detectChanges();
  }

  beforeEach(() => sessionStorage.removeItem(CHECKOUT_KEY_STORAGE));
  afterEach(() => {
    http.verify();
    sessionStorage.removeItem(CHECKOUT_KEY_STORAGE);
  });

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
  const type = (input: HTMLInputElement, value: string) => {
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };
  const twoSeats = (http: HttpTestingController) => http.expectOne('/api/cart').flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) });

  describe('paso 1, el carrito', () => {
    it('vacío: lo dice y lleva a las experiencias', async () => {
      const element: HTMLElement = (await render({}, (http) => http.expectOne('/api/cart').flush({ data: cart() }))).nativeElement;
      expect(text(element)).toContain('Tu carrito está vacío');
      expect(element.querySelector('a[href="/experiencias"]')).not.toBeNull();
      expect(element.querySelector('app-cart-layout')).toBeNull();
    });

    it('si falla: el motivo y reintentar', async () => {
      const fixture = await render({}, (http) => http.expectOne('/api/cart').flush(null, { status: 500, statusText: 'Error' }));
      const element: HTMLElement = fixture.nativeElement;
      expect(text(element.querySelector('[role="alert"]'))).toContain('Algo ha fallado');
      element.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
      http.expectOne('/api/cart').flush({ data: cart() });
    });

    it('con líneas: una por salida y sus cambios van al store', async () => {
      const items = [cartItem('a', { quantity: 2, subtotal: 240 }), cartItem('b')];
      const fixture = await render({}, (http) => http.expectOne('/api/cart').flush({ data: cart(items) }));
      const element: HTMLElement = fixture.nativeElement;
      expect(element.querySelectorAll('app-cart-item-details').length).toBe(2);
      expect(text(element.querySelector('.sub'))).toBe('2 salidas · 3 plazas');

      element.querySelector<HTMLButtonElement>('app-cart-item-details button[aria-label="Una plaza más"]')!.click();
      const patch = http.expectOne('/api/cart/items/a');
      expect(patch.request.body).toEqual({ quantity: 3 });
      patch.flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 }), cartItem('b')]) });
    });

    it('"Continuar" lleva al paso de asistentes (en la URL), sin crear el pedido', async () => {
      const fixture = await render({}, twoSeats);
      (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.checkout')!.click();
      await settle();
      expect(navigate).toHaveBeenCalledWith(['/carrito'], { queryParams: { paso: 'asistentes' } });
      http.expectNone('/payments/checkout');
    });
  });

  describe('paso 2, asistentes', () => {
    it('"Soy yo" marcado en la primera plaza con mi documento enmascarado; el resto, a mano', async () => {
      const fixture = await render({ paso: 'asistentes' }, (http) => {
        twoSeats(http);
        http.expectOne('/api/profile/me').flush(myProfile());
      });
      const element: HTMLElement = fixture.nativeElement;
      const seats = element.querySelectorAll('.seat');
      expect(seats.length).toBe(2);
      expect(seats[0].querySelector<HTMLInputElement>('.check input')!.checked).toBeTrue();
      expect(text(seats[0].querySelector('.me'))).toContain('Marta Ruiz Gómez');
      expect(text(seats[0].querySelector('.me'))).toContain('DNI •••• 678Z');
      expect(seats[1].querySelector<HTMLInputElement>('.check input')!.checked).toBeFalse();
      expect(seats[1].querySelector('input[formcontrolname="fullName"]')).not.toBeNull();
      expect(element.querySelector('.form-warning')).toBeNull();
    });

    it('"Ir al pago" sin rellenar: enseña los errores y no crea nada; rellenado, crea el pedido con los titulares y va al pago', async () => {
      const fixture = await render({ paso: 'asistentes' }, (http) => {
        twoSeats(http);
        http.expectOne('/api/profile/me').flush(myProfile());
      });
      const element: HTMLElement = fixture.nativeElement;
      element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await refresh(fixture);
      http.expectNone('/payments/checkout');
      expect(text(element.querySelector('.seat:nth-of-type(2), .seat + .seat'))).toContain('Escribe su nombre');

      const second = element.querySelectorAll('.seat')[1];
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="fullName"]')!, 'Luis Pardo');
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="email"]')!, 'Luis@Example.com ');
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="documentNumber"]')!, '12345678-z');
      element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await settle();
      const request = http.expectOne('/payments/checkout');
      expect(request.request.body).toEqual({
        expectedTotal: 240,
        holders: [
          {
            departureId: 'dep-a',
            tickets: [{ useProfile: true }, { fullName: 'Luis Pardo', email: 'luis@example.com', documentType: 'dni', documentNumber: '12345678Z' }],
          },
        ],
      });
      request.flush({ data: order() }, { status: 201, statusText: 'Created' });
      await settle();
      expect(navigate).toHaveBeenCalledWith(['/carrito'], { queryParams: { paso: 'pago', pedido: 'ord-1' } });
    });

    it('un DNI con la letra mal: el motivo, sin crear el pedido', async () => {
      const fixture = await render({ paso: 'asistentes' }, (http) => {
        twoSeats(http);
        http.expectOne('/api/profile/me').flush(myProfile());
      });
      const element: HTMLElement = fixture.nativeElement;
      const second = element.querySelectorAll('.seat')[1];
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="fullName"]')!, 'Luis Pardo');
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="email"]')!, 'luis@example.com');
      type(second.querySelector<HTMLInputElement>('input[formcontrolname="documentNumber"]')!, '12345678A');
      element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
      await refresh(fixture);
      http.expectNone('/payments/checkout');
      expect(text(second)).toContain('letra');
    });

    it('perfil incompleto: el aviso con el enlace a completarlo (y la vuelta), y "Soy yo" desmarcado y sin poder marcarse', async () => {
      const fixture = await render({ paso: 'asistentes' }, (http) => {
        twoSeats(http);
        http.expectOne('/api/profile/me').flush(myProfile(false));
      });
      const element: HTMLElement = fixture.nativeElement;
      expect(text(element.querySelector('.form-warning'))).toContain('Documento');
      const link = element.querySelector<HTMLAnchorElement>('.form-warning a')!;
      expect(decodeURIComponent(link.getAttribute('href') ?? '')).toBe('/mi-cuenta/documento?volver=/carrito?paso=asistentes');
      const boxes = element.querySelectorAll<HTMLInputElement>('.seat .check input');
      expect([...boxes].map((box) => [box.checked, box.disabled])).toEqual([
        [false, true],
        [false, true],
      ]);
      expect(element.querySelectorAll('.seat input[formcontrolname="fullName"]').length).toBe(2);
    });
  });

  describe('paso 3, pago', () => {
    let orders: jasmine.SpyObj<OrderService>;
    let payments: jasmine.SpyObj<PaymentService>;

    function services() {
      orders = jasmine.createSpyObj<OrderService>('OrderService', ['find', 'cancel']);
      payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['intent', 'confirm']);
      orders.find.and.resolveTo(order());
      payments.intent.and.resolveTo({ clientSecret: 'pi_1_secret_x', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' });
      return [
        { provide: OrderService, useValue: orders },
        { provide: PaymentService, useValue: payments },
      ];
    }

    it('el pedido de la URL: el formulario de pago con la cuenta atrás, y los pasos anteriores cerrados', async () => {
      const fixture = await render({ paso: 'pago', pedido: 'ord-1' }, (http) => http.expectOne('/api/cart').flush({ data: cart() }), services());
      await refresh(fixture);
      const element: HTMLElement = fixture.nativeElement;
      expect(orders.find).toHaveBeenCalledWith('ord-1', jasmine.anything());
      expect(element.querySelector('app-payment-form')).not.toBeNull();
      expect(text(element.querySelector('[role="timer"]'))).toBe('10:00');
      expect(text(element.querySelector('app-order-summary'))).toContain('240');
      expect(element.querySelector('app-checkout-steps a')).toBeNull();
      expect(element.querySelector('.cancel')).not.toBeNull();
    });

    it('sin pedido en la URL: vuelve a asistentes', async () => {
      await render({ paso: 'pago' }, (http) => http.expectOne('/api/cart').flush({ data: cart() }), services());
      expect(navigate).toHaveBeenCalledWith(['/carrito'], { queryParams: { paso: 'asistentes' }, replaceUrl: true });
      expect(orders.find).not.toHaveBeenCalled();
    });
  });
});
