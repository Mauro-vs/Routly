import { HttpErrorResponse, provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { TimeoutError } from 'rxjs';

import { AuthUser } from '../auth/auth.models';
import { AuthStore, SESSION_KEY } from '../auth/auth.store';
import { EMPTY_CART } from './cart.models';
import { CHECKOUT_KEY_STORAGE, CartStore, cartErrorMessage } from './cart.store';
import { CheckoutHolders } from '../checkout/checkout.models';
import { order } from '../checkout/testing/checkout.fixtures';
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

  describe('Idempotency-Key de "Añadir al carrito"', () => {
    const input = { departureId: 'dep-a', quantity: 2 };
    const ok = { data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) };
    const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;

    // Pulsa "Añadir" y responde con respond: devuelve la clave que llevaba la petición
    async function addWith(value: { departureId: string; quantity: number }, respond: (request: ReturnType<HttpTestingController['expectOne']>) => void): Promise<string> {
      const done = store.add(value);
      const request = http.expectOne(`${URL}/items`);
      const key = request.request.headers.get('Idempotency-Key') ?? '';
      respond(request);
      await done;
      return key;
    }
    const success = (request: ReturnType<HttpTestingController['expectOne']>) => request.flush(ok, { status: 201, statusText: 'Created' });
    const offline = (request: ReturnType<HttpTestingController['expectOne']>) => request.error(new ProgressEvent('error'));
    const serverDown = (request: ReturnType<HttpTestingController['expectOne']>) => request.flush({ statusCode: 503, message: 'x' }, { status: 503, statusText: 'Unavailable' });
    const noSeats = (request: ReturnType<HttpTestingController['expectOne']>) =>
      request.flush({ statusCode: 409, message: 'x', code: 'NOT_ENOUGH_SEATS' }, { status: 409, statusText: 'Conflict' });

    it('cada intención lleva su clave: un UUID v4, distinto cada vez', async () => {
      const first = await addWith(input, success);
      const second = await addWith(input, success);
      expect(first).toMatch(UUID_V4);
      expect(second).toMatch(UUID_V4);
      expect(second).not.toBe(first);
    });

    it('tras un fallo de red o un 5xx, reintentar lo mismo reutiliza la clave; tras el éxito, la siguiente es nueva', async () => {
      const first = await addWith(input, offline);
      expect(store.error()).toContain('No hemos podido conectar');
      const retried = await addWith(input, serverDown);
      expect(retried).toBe(first);
      const third = await addWith(input, success);
      expect(third).toBe(first);
      expect(store.totalItems()).toBe(2);
      const next = await addWith(input, success);
      expect(next).not.toBe(first);
    });

    it('tras un 4xx de negocio, o con otra salida u otras plazas, la clave es nueva', async () => {
      const failed = await addWith(input, noSeats);
      expect(await addWith(input, noSeats)).not.toBe(failed);

      const lost = await addWith(input, offline);
      expect(await addWith({ ...input, quantity: 3 }, success)).not.toBe(lost);
    });

    it('si la misma clave sigue en curso (IDEMPOTENCY_IN_PROGRESS), se reutiliza y se avisa', async () => {
      const first = await addWith(input, (request) =>
        request.flush({ statusCode: 409, message: 'x', code: 'IDEMPOTENCY_IN_PROGRESS' }, { status: 409, statusText: 'Conflict' }),
      );
      expect(store.error()).toBe('Todavía estamos añadiendo esa salida. Espera un momento.');
      expect(await addWith(input, success)).toBe(first);
    });

    it('al cerrar sesión se olvida la clave pendiente', async () => {
      signIn();
      http.expectOne(URL).flush({ data: cart() });
      const lost = await addWith(input, offline);
      auth.clear();
      TestBed.tick();
      signIn();
      http.expectOne(URL).flush({ data: cart() });
      expect(await addWith(input, success)).not.toBe(lost);
    });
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
      expect(cartErrorMessage(apiError(409, 'IDEMPOTENCY_IN_PROGRESS'))).toContain('Todavía estamos añadiendo');
      expect(cartErrorMessage(apiError(422, 'IDEMPOTENCY_KEY_REUSED'))).toContain('nuestro lado');
    });

    it('y lo demás por su status', () => {
      expect(cartErrorMessage(apiError(400))).toContain('tantas plazas');
      expect(cartErrorMessage(apiError(401))).toContain('Entra otra vez');
      expect(cartErrorMessage(apiError(500))).toContain('nuestro lado');
      expect(cartErrorMessage(new TimeoutError())).toContain('tardando');
      expect(cartErrorMessage(new Error('x'))).toContain('Algo ha fallado');
    });
  });

  describe('checkout ("Ir al pago")', () => {
    const ORDERS = '/payments/checkout';
    type Request = ReturnType<HttpTestingController['expectOne']>;
    const settle = () => new Promise((resolve) => setTimeout(resolve));
    const HOLDERS: CheckoutHolders[] = [
      {
        departureId: 'dep-a',
        tickets: [{ useProfile: true }, { fullName: 'Luis Pardo', email: 'luis@example.com', documentType: 'nie', documentNumber: 'X1234567L' }],
      },
    ];

    beforeEach(() => sessionStorage.removeItem(CHECKOUT_KEY_STORAGE));
    afterEach(() => sessionStorage.removeItem(CHECKOUT_KEY_STORAGE));

    async function loaded(): Promise<void> {
      const load = store.load();
      http.expectOne(URL).flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) });
      await load;
    }

    // Pulsa "Ir al pago" y responde con respond: devuelve el resultado y la clave
    async function checkoutWith(respond: (request: Request) => void, holders = HOLDERS) {
      const done = store.checkout(holders);
      const request = http.expectOne(ORDERS);
      const key = request.request.headers.get('Idempotency-Key') ?? '';
      const body = request.request.body;
      respond(request);
      await settle();
      return { done, key, body };
    }

    it('crea el pedido con el total que se ve, los titulares y una clave; el carrito queda vacío', async () => {
      await loaded();
      const { done, key, body } = await checkoutWith((request) => request.flush({ data: order() }, { status: 201, statusText: 'Created' }));
      expect(body).toEqual({ expectedTotal: 240, holders: HOLDERS });
      expect(key).toMatch(/^[0-9a-f-]{36}$/);
      expect((await done)?._id).toBe('ord-1');
      expect(store.isEmpty()).toBeTrue();
      expect(store.checkingOut()).toBeFalse();
      // Hecho: la clave se olvida
      expect(sessionStorage.getItem(CHECKOUT_KEY_STORAGE)).toBeNull();
    });

    it('el total ha cambiado: relee el carrito y enseña el aviso', async () => {
      await loaded();
      const { done } = await checkoutWith((request) =>
        request.flush({ statusCode: 409, message: 'x', code: 'CART_TOTAL_CHANGED' }, { status: 409, statusText: 'Conflict' }),
      );
      http.expectOne(URL).flush({ data: cart([cartItem('a', { quantity: 2, price: 130, subtotal: 260, status: 'price_changed', previousPrice: 120 })]) });
      expect(await done).toBeNull();
      expect(store.total()).toBe(260);
      expect(store.error()).toContain('El total del carrito ha cambiado');
      expect(store.errorCode()).toBe('CART_TOTAL_CHANGED');
    });

    it('un titular repetido: el error dice cuál es el problema y el carrito sigue', async () => {
      await loaded();
      const { done } = await checkoutWith((request) =>
        request.flush({ statusCode: 422, message: 'x', code: 'DUPLICATE_HOLDER' }, { status: 422, statusText: 'Unprocessable' }),
      );
      expect(await done).toBeNull();
      expect(store.errorCode()).toBe('DUPLICATE_HOLDER');
      expect(store.error()).toContain('documento');
      expect(store.isEmpty()).toBeFalse();
    });

    it('sin red: al volver a pulsar con lo mismo reutiliza la clave (también tras recargar); con otros titulares o total, nueva', async () => {
      await loaded();
      const lost = await checkoutWith((request) => request.error(new ProgressEvent('error')));
      expect(await lost.done).toBeNull();
      expect(store.error()).toContain('No hemos podido conectar');
      const retried = await checkoutWith((request) => request.flush({ statusCode: 503, message: 'x' }, { status: 503, statusText: 'Unavailable' }));
      await retried.done;
      expect(retried.key).toBe(lost.key);
      // La clave está en sessionStorage: una recarga la recupera
      expect(JSON.parse(sessionStorage.getItem(CHECKOUT_KEY_STORAGE) ?? '{}').key).toBe(lost.key);

      const otherHolders = await checkoutWith(
        (request) => request.flush({ statusCode: 503, message: 'x' }, { status: 503, statusText: 'Unavailable' }),
        [{ departureId: 'dep-a', tickets: [{ useProfile: true }, { useProfile: true }] }],
      );
      await otherHolders.done;
      expect(otherHolders.key).not.toBe(lost.key);

      const load = store.load();
      http.expectOne(URL).flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 })]) });
      await load;
      const other = await checkoutWith((request) => request.flush({ data: order({ _id: 'ord-2' }) }, { status: 201, statusText: 'Created' }));
      await other.done;
      expect(other.key).not.toBe(lost.key);
    });
  });
});
