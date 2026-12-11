import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { TimeoutError } from 'rxjs';

import { errorCode, isAbortError, mightHaveArrived } from '../api/api-error';
import { AuthStore } from '../auth/auth.store';
import { CART_CHANGED_CODES, checkoutErrorMessage } from '../checkout/checkout-errors';
import { CheckoutHolders, Order } from '../checkout/checkout.models';
import { OrderService } from '../checkout/order.service';
import { AddToCart, Cart, EMPTY_CART, countsInTotal } from './cart.models';
import { CartService } from './cart.service';

export type CartStatus = 'idle' | 'loading' | 'ready' | 'error';

// ---------- Los errores, en español ----------

// "only 2 seats left" (details de NOT_ENOUGH_SEATS): las plazas libres, si vienen
function seatsLeftFrom(error: HttpErrorResponse): number | null {
  const details: unknown = (error.error as { details?: unknown } | null)?.details;
  if (!Array.isArray(details)) return null;
  const match = /\d+/.exec(String((details[0] as { message?: unknown } | undefined)?.message ?? ''));
  return match ? Number(match[0]) : null;
}

/** Por qué no se ha podido cambiar el carrito, en español. */
export function cartErrorMessage(error: unknown): string {
  if (error instanceof TimeoutError) return 'Está tardando demasiado en responder. Vuelve a intentarlo.';
  if (!(error instanceof HttpErrorResponse)) return 'Algo ha fallado. Vuelve a intentarlo.';

  switch (errorCode(error)) {
    case 'NOT_ENOUGH_SEATS': {
      const seats = seatsLeftFrom(error);
      if (seats === 0) return 'Ya no quedan plazas en esa salida.';
      if (seats === null) return 'No quedan tantas plazas en esa salida.';
      return seats === 1 ? 'Solo queda 1 plaza en esa salida.' : `Solo quedan ${seats} plazas en esa salida.`;
    }
    case 'DEPARTURE_NOT_AVAILABLE':
      return 'Esa salida ya no se puede reservar.';
    case 'DEPARTURE_NOT_FOUND':
      return 'Esa salida ya no existe.';
    case 'CART_FULL':
      return 'Tu carrito ya tiene el máximo de salidas distintas. Quita alguna para añadir otra.';
    case 'CART_ITEM_NOT_FOUND':
      return 'Esa salida ya no estaba en tu carrito.';
    case 'IDEMPOTENCY_IN_PROGRESS':
      return 'Todavía estamos añadiendo esa salida. Espera un momento.';
    // IDEMPOTENCY_KEY_REUSED sería un fallo de la web: el mensaje genérico de su status
  }

  switch (error.status) {
    case 0:
      return 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.';
    case 400:
      return 'No se pueden pedir tantas plazas de una misma salida.';
    case 401:
      return 'Tu sesión ha terminado. Entra otra vez para usar el carrito.';
    case 429:
      return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
    default:
      return 'Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos.';
  }
}

// ---------- La clave de "Añadir al carrito" ----------

const sameAdd = (a: AddToCart, b: AddToCart): boolean => a.departureId === b.departureId && a.quantity === b.quantity;

// ---------- La clave de "Ir al pago" ----------

/** Dónde se guarda la clave del checkout: sobrevive a recargar la página (sessionStorage) */
export const CHECKOUT_KEY_STORAGE = 'routly-web.checkout-key';

/**
 * La Idempotency-Key del checkout, una por intención: la misma mientras no cambien ni el total ni
 * los titulares (signature), también tras recargar. Así un doble clic, un fallo de red o una recarga
 * dan el mismo pedido; cambiar algo es otra intención y otra clave.
 */
function checkoutKeyFor(signature: string): string {
  try {
    const saved = JSON.parse(sessionStorage.getItem(CHECKOUT_KEY_STORAGE) ?? 'null') as { signature?: string; key?: string } | null;
    if (saved?.signature === signature && saved.key) return saved.key;
  } catch {
    // Algo raro guardado: se ignora
  }
  const key = crypto.randomUUID();
  try {
    sessionStorage.setItem(CHECKOUT_KEY_STORAGE, JSON.stringify({ signature, key }));
  } catch {
    // Sin sessionStorage (modo privado estricto): la clave vale para esta página
  }
  return key;
}

function forgetCheckoutKey(): void {
  try {
    sessionStorage.removeItem(CHECKOUT_KEY_STORAGE);
  } catch {
    // Nada que borrar
  }
}

// ---------- El estado ----------

/**
 * El carrito de la sesión, con signals. Es de toda la web (root): lo usan la página /carrito, el
 * contador de la cabecera y el botón "Añadir al carrito" del detalle.
 *
 * Flujo: componente → CartStore → CartService → ApiService → /api/cart. El store no calcula nada:
 * cada operación devuelve el carrito entero ya recalculado por la API (precios, plazas libres,
 * totales) y aquí solo se sustituye.
 *
 * Sigue a la sesión: al entrar un cliente carga su carrito; al salir lo olvida sin pedir nada.
 */
@Injectable({ providedIn: 'root' })
export class CartStore {
  private readonly service = inject(CartService);
  private readonly auth = inject(AuthStore);
  private readonly orders = inject(OrderService);

  // La carga en curso: si llega otra (o se cierra la sesión), se aborta y nunca pisa a la nueva
  private controller: AbortController | null = null;
  // El último "Añadir al carrito" que falló sin saber si llegó: su entrada y su Idempotency-Key
  private pendingAdd: { input: AddToCart; key: string } | null = null;

  private readonly _cart = signal<Cart>(EMPTY_CART);
  private readonly _status = signal<CartStatus>('idle');
  private readonly _error = signal<string | null>(null);
  private readonly _errorCode = signal<string | null>(null);
  private readonly _adding = signal(false);
  private readonly _clearing = signal(false);
  private readonly _checkingOut = signal(false);
  private readonly _pendingItemId = signal<string | null>(null);

  readonly cart = this._cart.asReadonly();
  readonly status = this._status.asReadonly();
  /** El último fallo, ya en español (de cargar o de un cambio) */
  readonly error = this._error.asReadonly();
  /** El code del último fallo del checkout (para saber a qué paso volver) */
  readonly errorCode = this._errorCode.asReadonly();
  readonly adding = this._adding.asReadonly();
  readonly clearing = this._clearing.asReadonly();
  /** Creando el pedido ("Ir al pago", desactivado mientras tanto) */
  readonly checkingOut = this._checkingOut.asReadonly();
  /** La línea que se está cambiando o quitando, para desactivar sus botones */
  readonly pendingItemId = this._pendingItemId.asReadonly();

  readonly loading = computed(() => this._status() === 'loading');
  readonly items = computed(() => this._cart().items);
  readonly totalItems = computed(() => this._cart().totalItems);
  readonly total = computed(() => this._cart().total);
  readonly isEmpty = computed(() => this._cart().items.length === 0);
  /** Alguna línea con aviso: precio cambiado, pocas plazas o no disponible */
  readonly hasWarnings = computed(() => this._cart().items.some((item) => item.status !== 'ok'));
  /** Se podría finalizar: hay algo y todas las líneas se pueden comprar */
  readonly canCheckout = computed(() => !this.isEmpty() && this._cart().items.every(countsInTotal));

  constructor() {
    // Un cliente nuevo (al entrar o al restaurar la sesión): su carrito. Al cerrarla: se olvida.
    // Sin cambio de cliente no hace nada (así no aborta una carga que ha pedido la página)
    let current: string | null = null;
    effect(() => {
      const userId = this.auth.user()?.id ?? null;
      if (userId === current) return;
      current = userId;
      untracked(() => (userId ? void this.load() : this.reset()));
    });
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  /** Mi carrito, de la API. */
  async load(): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._status.set('loading');
    this._error.set(null);
    try {
      const cart = await this.service.find(controller.signal);
      if (controller.signal.aborted) return;
      this._cart.set(cart);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(cartErrorMessage(error));
      this._status.set('error');
    }
  }

  /**
   * Añade plazas de una salida. true si ha ido bien; si no, el motivo queda en error().
   *
   * Cada intención del cliente lleva su Idempotency-Key (crypto.randomUUID()). Si falla sin saber
   * si llegó (red, tiempo, 5xx), la clave se guarda y, si vuelve a pulsar con la misma salida y
   * las mismas plazas, se reutiliza: la API no suma dos veces. Tras un éxito, un 4xx o con otra
   * entrada, la siguiente clave es nueva.
   */
  async add(input: AddToCart): Promise<boolean> {
    const key = this.pendingAdd && sameAdd(this.pendingAdd.input, input) ? this.pendingAdd.key : crypto.randomUUID();
    this.pendingAdd = null;
    this._adding.set(true);
    try {
      return await this.change(() => this.service.add(input, key), (error) => {
        if (mightHaveArrived(error)) this.pendingAdd = { input, key };
      });
    } finally {
      this._adding.set(false);
    }
  }

  setQuantity(itemId: string, quantity: number): Promise<boolean> {
    return this.changeItem(itemId, () => this.service.setQuantity(itemId, quantity));
  }

  remove(itemId: string): Promise<boolean> {
    return this.changeItem(itemId, () => this.service.remove(itemId));
  }

  async clear(): Promise<boolean> {
    this._clearing.set(true);
    try {
      return await this.change(() => this.service.clear());
    } finally {
      this._clearing.set(false);
    }
  }

  /**
   * "Ir al pago": crea el pedido con todo el carrito y un titular por plaza (paso "Asistentes"), y
   * aparta sus plazas 15 minutos. Devuelve el pedido (la página pasa al paso "Pago") o null, con el
   * motivo en error() y el code en errorCode().
   *
   * Manda el total que está viendo el rider (expectedTotal): si la API calcula otro (un precio
   * nuevo) o alguna salida ya no se puede comprar, se relee el carrito para que lo vea antes de
   * pagar. La Idempotency-Key es una por intención (checkoutKeyFor): el mismo total y los mismos
   * titulares reutilizan la clave, y la API no crea dos pedidos.
   */
  async checkout(holders: CheckoutHolders[]): Promise<Order | null> {
    if (this._checkingOut()) return null;
    const total = this.total();
    const key = checkoutKeyFor(JSON.stringify({ total, holders }));
    this._checkingOut.set(true);
    this._error.set(null);
    this._errorCode.set(null);
    try {
      const order = await this.orders.create(total, holders, key);
      forgetCheckoutKey();
      // La API ya ha vaciado el carrito en la misma transacción
      this.controller?.abort();
      this._cart.set(EMPTY_CART);
      this._status.set('ready');
      return order;
    } catch (error) {
      const message = checkoutErrorMessage(error);
      const code = errorCode(error);
      if (CART_CHANGED_CODES.includes(code ?? '')) await this.load();
      this._error.set(message);
      this._errorCode.set(code ?? null);
      return null;
    } finally {
      this._checkingOut.set(false);
    }
  }

  /** Olvida el carrito (al cerrar sesión): sin pedir nada. */
  reset(): void {
    this.controller?.abort();
    this.controller = null;
    this.pendingAdd = null;
    this._cart.set(EMPTY_CART);
    this._status.set('idle');
    this._error.set(null);
  }

  // Un cambio en una línea: sus botones, desactivados mientras tanto
  private async changeItem(itemId: string, request: () => Promise<Cart>): Promise<boolean> {
    this._pendingItemId.set(itemId);
    try {
      return await this.change(request);
    } finally {
      this._pendingItemId.set(null);
    }
  }

  // Cualquier cambio: la respuesta es el carrito nuevo. Una carga en curso se aborta, que es más vieja
  // onError: lo que hace add con el fallo (guardar su clave), antes de traducirlo
  private async change(request: () => Promise<Cart>, onError?: (error: unknown) => void): Promise<boolean> {
    this._error.set(null);
    try {
      const cart = await request();
      this.controller?.abort();
      this._cart.set(cart);
      this._status.set('ready');
      return true;
    } catch (error) {
      onError?.(error);
      this._error.set(cartErrorMessage(error));
      return false;
    }
  }
}
