import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { cart, cartItem } from '../../../core/cart/testing/cart.fixtures';
import { paymentsOrder } from '../../../core/checkout/testing/checkout.fixtures';
import { CartPageComponent } from './cart-page.component';

describe('CartPageComponent', () => {
  let http: HttpTestingController;

  async function render(respond: (http: HttpTestingController) => void) {
    TestBed.configureTestingModule({
      imports: [CartPageComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CartPageComponent);
    fixture.detectChanges();
    respond(http);
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => http.verify());

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('vacío: lo dice y lleva a las experiencias', async () => {
    const element: HTMLElement = (await render((http) => http.expectOne('/api/cart').flush({ data: cart() }))).nativeElement;
    expect(text(element)).toContain('Tu carrito está vacío');
    expect(element.querySelector('a[href="/experiencias"]')).not.toBeNull();
    expect(element.querySelector('app-cart-layout')).toBeNull();
  });

  it('si falla: el motivo y reintentar', async () => {
    const fixture = await render((http) => http.expectOne('/api/cart').flush(null, { status: 500, statusText: 'Error' }));
    const element: HTMLElement = fixture.nativeElement;
    expect(text(element.querySelector('[role="alert"]'))).toContain('Algo ha fallado');

    element.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    http.expectOne('/api/cart').flush({ data: cart() });
  });

  it('con líneas: una por salida en el layout, y sus cambios van al store', async () => {
    const items = [cartItem('a', { quantity: 2, subtotal: 240 }), cartItem('b')];
    const fixture = await render((http) => http.expectOne('/api/cart').flush({ data: cart(items) }));
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelectorAll('app-cart-item-details').length).toBe(2);
    expect(text(element.querySelector('.sub'))).toBe('2 salidas · 3 plazas');

    element.querySelector<HTMLButtonElement>('app-cart-item-details button[aria-label="Una plaza más"]')!.click();
    const patch = http.expectOne('/api/cart/items/a');
    expect(patch.request.body).toEqual({ quantity: 3 });
    patch.flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 }), cartItem('b')]) });

    element.querySelectorAll<HTMLButtonElement>('app-cart-item-details .remove')[1].click();
    const remove = http.expectOne('/api/cart/items/b');
    expect(remove.request.method).toBe('DELETE');
    remove.flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 })]) });
  });

  it('"Finalizar reserva" crea el pedido y lleva a pagarlo', async () => {
    const fixture = await render((http) => http.expectOne('/api/cart').flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) }));
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    (fixture.nativeElement as HTMLElement).querySelector<HTMLButtonElement>('.checkout')!.click();
    const request = http.expectOne('/payments/checkout');
    expect(request.request.body).toEqual({ expectedTotal: 240 });
    request.flush({ data: paymentsOrder() }, { status: 201, statusText: 'Created' });
    await new Promise((resolve) => setTimeout(resolve));
    expect(navigate).toHaveBeenCalledWith(['/reserva', 'ord-1']);
  });
});
