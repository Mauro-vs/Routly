import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TimeoutError } from 'rxjs';

import { AuthUser } from '../auth/auth.models';
import { AuthStore, SESSION_KEY } from '../auth/auth.store';
import { EMPTY_CART } from './cart.models';
import { CartStore, cartErrorMessage } from './cart.store';
import { cart, cartItem } from './testing/cart.fixtures';

const URL = '/api/cart';
const RIDER: AuthUser = { id: 'u1', name: 'Lucía Pérez', email: 'lucia@routly.dev', role: 'rider' };

const apiError = (status: number, code?: string, details?: unknown) =>
  new HttpErrorResponse({ status, error: { statusCode: status, message: 'x', ...(code && { code }), ...(details !== undefined && { details }) } });

describe('CartStore', () => {
  let store: CartStore;
  let auth: AuthStore;
  let http: HttpTestingController;

  beforeEach(() => {
    localStorage.removeItem(SESSION_KEY);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    store = TestBed.inject(CartStore);
    auth = TestBed.inject(AuthStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => {
    http.verify();
    localStorage.removeItem(SESSION_KEY);
  });

  // Entra un cliente: el effect del store pide su carrito
  function signIn(): void {
    auth.signIn({ expiresIn: 900, refreshExpiresIn: 3600, user: RIDER });
    TestBed.tick();
  }

  it('sin sesión no pide nada y el carrito está vacío', () => {
    TestBed.tick();
    http.expectNone(URL);
    expect(store.cart()).toEqual(EMPTY_CART);
    expect(store.status()).toBe('idle');
    expect(store.isEmpty()).toBeTrue();
    expect(store.canCheckout()).toBeFalse();
  });

  it('al entrar carga el carrito, y los computed salen de lo que manda la API', async () => {
    signIn();
    expect(store.loading()).toBeTrue();
    http.expectOne(URL).flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 }), cartItem('b')]) });
    await Promise.resolve();
    await Promise.resolve();

    expect(store.status()).toBe('ready');
    expect(store.items().length).toBe(2);
    expect(store.totalItems()).toBe(3);
    expect(store.total()).toBe(360);
    expect(store.hasWarnings()).toBeFalse();
    expect(store.canCheckout()).toBeTrue();
  });

  it('una línea con aviso: hasWarnings; una que no cuenta, además, no deja finalizar', async () => {
    const load = store.load();
    http.expectOne(URL).flush({ data: cart([cartItem('a', { status: 'price_changed', previousPrice: 100 })]) });
    await load;
    expect(store.hasWarnings()).toBeTrue();
    expect(store.canCheckout()).toBeTrue();

    const again = store.load();
    http.expectOne(URL).flush({ data: cart([cartItem('a'), cartItem('b', { status: 'unavailable' })]) });
    await again;
    expect(store.canCheckout()).toBeFalse();
  });

  it('una carga aborta la anterior: la vieja no pisa a la nueva', async () => {
    void store.load();
    const old = http.expectOne(URL);
    const done = store.load();
    expect(old.cancelled).toBeTrue();
    http.expectOne(URL).flush({ data: cart([cartItem('nueva')]) });
    await done;
    expect(store.items().map((item) => item._id)).toEqual(['nueva']);
  });

  it('si falla la carga: status error y el motivo en español', async () => {
    const load = store.load();
    http.expectOne(URL).flush(null, { status: 0, statusText: 'Unknown Error' });
    await load;
    expect(store.status()).toBe('error');
    expect(store.error()).toContain('No hemos podido conectar');
  });

  it('add: POST /items y el carrito pasa a ser el que devuelve la API', async () => {
    const done = store.add({ departureId: 'dep-a', quantity: 2 });
    expect(store.adding()).toBeTrue();
    const request = http.expectOne(`${URL}/items`);
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ departureId: 'dep-a', quantity: 2 });
    request.flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) }, { status: 201, statusText: 'Created' });

    expect(await done).toBeTrue();
    expect(store.adding()).toBeFalse();
    expect(store.totalItems()).toBe(2);
    expect(store.status()).toBe('ready');
  });

  it('add que falla: false, el carrito no cambia y el motivo traducido', async () => {
    const done = store.add({ departureId: 'dep-a', quantity: 5 });
    http.expectOne(`${URL}/items`).flush(
      { statusCode: 409, message: 'x', code: 'NOT_ENOUGH_SEATS', details: [{ field: 'quantity', message: 'only 2 seats left' }] },
      { status: 409, statusText: 'Conflict' },
    );
    expect(await done).toBeFalse();
    expect(store.cart()).toEqual(EMPTY_CART);
    expect(store.error()).toBe('Solo quedan 2 plazas en esa salida.');
  });

  it('setQuantity, remove y clear: PATCH y DELETE, con la línea pendiente mientras tanto', async () => {
    const changed = store.setQuantity('a', 3);
    expect(store.pendingItemId()).toBe('a');
    const patch = http.expectOne(`${URL}/items/a`);
    expect(patch.request.method).toBe('PATCH');
    expect(patch.request.body).toEqual({ quantity: 3 });
    patch.flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 })]) });
    expect(await changed).toBeTrue();
    expect(store.pendingItemId()).toBeNull();
    expect(store.totalItems()).toBe(3);

    const removed = store.remove('a');
    const remove = http.expectOne(`${URL}/items/a`);
    expect(remove.request.method).toBe('DELETE');
    remove.flush({ data: cart([]) });
    await removed;
    expect(store.isEmpty()).toBeTrue();

    const cleared = store.clear();
    expect(store.clearing()).toBeTrue();
    const clear = http.expectOne(URL);
    expect(clear.request.method).toBe('DELETE');
    clear.flush({ data: cart([]) });
    expect(await cleared).toBeTrue();
    expect(store.clearing()).toBeFalse();
  });

  it('al cerrar sesión se vacía sin pedir nada', async () => {
    signIn();
    http.expectOne(URL).flush({ data: cart([cartItem('a')]) });
    await Promise.resolve();
    await Promise.resolve();
    expect(store.isEmpty()).toBeFalse();

    auth.clear();
    TestBed.tick();
    http.expectNone(URL);
    expect(store.cart()).toEqual(EMPTY_CART);
    expect(store.status()).toBe('idle');
  });

  describe('cartErrorMessage', () => {
    it('traduce los code del carrito', () => {
      expect(cartErrorMessage(apiError(409, 'NOT_ENOUGH_SEATS', [{ field: 'quantity', message: 'only 1 seats left' }]))).toBe('Solo queda 1 plaza en esa salida.');
      expect(cartErrorMessage(apiError(409, 'NOT_ENOUGH_SEATS', [{ field: 'quantity', message: 'only 0 seats left' }]))).toBe('Ya no quedan plazas en esa salida.');
      expect(cartErrorMessage(apiError(409, 'NOT_ENOUGH_SEATS'))).toBe('No quedan tantas plazas en esa salida.');
      expect(cartErrorMessage(apiError(409, 'DEPARTURE_NOT_AVAILABLE'))).toBe('Esa salida ya no se puede reservar.');
      expect(cartErrorMessage(apiError(404, 'DEPARTURE_NOT_FOUND'))).toBe('Esa salida ya no existe.');
      expect(cartErrorMessage(apiError(409, 'CART_FULL'))).toContain('máximo de salidas');
      expect(cartErrorMessage(apiError(404, 'CART_ITEM_NOT_FOUND'))).toContain('ya no estaba');
    });

    it('y lo demás por su status', () => {
      expect(cartErrorMessage(apiError(400))).toContain('tantas plazas');
      expect(cartErrorMessage(apiError(401))).toContain('Entra otra vez');
      expect(cartErrorMessage(apiError(500))).toContain('nuestro lado');
      expect(cartErrorMessage(new TimeoutError())).toContain('tardando');
      expect(cartErrorMessage(new Error('x'))).toContain('Algo ha fallado');
    });
  });
});
