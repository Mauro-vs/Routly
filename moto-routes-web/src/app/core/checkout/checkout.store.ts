import { DOCUMENT, DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';
import type { StripeElements } from '@stripe/stripe-js';

import { errorCode, isAbortError, mightHaveArrived } from '../api/api-error';
import { checkoutCodeMessage, checkoutErrorMessage } from './checkout-errors';
import { Order, PaymentIntentInfo } from './checkout.models';
import { OrderService } from './order.service';
import { PaymentService } from './payment.service';
import { StripeService } from './stripe.service';

/**
 * Cómo está la pantalla de pago:
 *   loading     leyendo el pedido y pidiendo su PaymentIntent
 *   ready       el formulario de Stripe, listo para pagar
 *   paying      pagando (el botón, desactivado: un doble clic no paga dos veces)
 *   processing  el banco aún lo está confirmando: se vuelve a preguntar solo
 *   paid        pagado: reservas confirmadas
 *   failed      rechazado (o sin completar): se puede probar otra vez mientras no caduque
 *   expired     se acabó el tiempo: las plazas han vuelto a la salida
 *   cancelled   el rider canceló el pedido
 *   refunded    pagó tarde y ya no quedaban plazas: se le ha devuelto el dinero
 *   error       no se ha podido ni leer el pedido
 */
export type CheckoutPhase = 'loading' | 'ready' | 'paying' | 'processing' | 'paid' | 'failed' | 'expired' | 'cancelled' | 'refunded' | 'error';

/** Cuánto esperar antes de volver a preguntar por un pago en processing (ms) */
export const CHECKOUT_POLL_DELAYS = new InjectionToken<readonly number[]>('CHECKOUT_POLL_DELAYS', {
  factory: () => [2000, 4000, 8000],
});

/** La hora de ahora (ms). Los specs ponen la suya para probar la cuenta atrás */
export const CHECKOUT_CLOCK = new InjectionToken<() => number>('CHECKOUT_CLOCK', { factory: () => () => Date.now() });

/** Lo que trae la URL al volver del banco (3D Secure) */
export interface StripeReturnParams {
  payment_intent?: string | null;
  redirect_status?: string | null;
}

const PAYABLE: readonly CheckoutPhase[] = ['ready', 'failed'];

/**
 * El pago de un pedido, con signals: el paso "Pago" de /carrito y el detalle de una compra
 * (/mi-cuenta/compras/:orderId, que es también la vuelta del banco). Uno por pantalla: la página lo
 * pone en sus providers y muere con ella (con su cuenta atrás).
 *
 * Flujo: página → CheckoutStore → OrderService / PaymentService → ApiService → /payments, y
 * StripeService → Stripe. La tarjeta va directa de la web a Stripe; la API pregunta a Stripe si se
 * ha cobrado antes de confirmar nada:
 *
 *   start      pedido pending → PaymentIntent (siempre el mismo) → ready
 *   pay        stripe.confirmPayment → sin error → confirm
 *   confirm    /confirm: paid, o processing y se vuelve a preguntar a los 2, 4 y 8 s
 *   resume     vuelta del banco (?payment_intent=...): confirm sin pedir nada al rider
 */
@Injectable()
export class CheckoutStore {
  private readonly orders = inject(OrderService);
  private readonly payments = inject(PaymentService);
  private readonly stripe = inject(StripeService);
  private readonly pollDelays = inject(CHECKOUT_POLL_DELAYS);
  private readonly clock = inject(CHECKOUT_CLOCK);
  private readonly document = inject(DOCUMENT);

  private controller: AbortController | null = null;
  private destroyed = false;
  private timer: ReturnType<typeof setInterval> | null = null;

  private readonly _order = signal<Order | null>(null);
  private readonly _intent = signal<PaymentIntentInfo | null>(null);
  private readonly _phase = signal<CheckoutPhase>('loading');
  private readonly _error = signal<string | null>(null);
  private readonly _cancelling = signal(false);
  private readonly _now = signal(this.clock());

  readonly order = this._order.asReadonly();
  readonly phase = this._phase.asReadonly();
  /** El último fallo, ya en español (el rechazo de la tarjeta, con el mensaje de Stripe) */
  readonly error = this._error.asReadonly();
  readonly cancelling = this._cancelling.asReadonly();
  /** Para montar el Payment Element */
  readonly clientSecret = computed(() => this._intent()?.clientSecret ?? null);
  /** Segundos que quedan de plazas apartadas (0 al acabar) */
  readonly secondsLeft = computed(() => {
    const order = this._order();
    if (!order) return 0;
    return Math.max(0, Math.floor((new Date(order.expiresAt).getTime() - this._now()) / 1000));
  });
  /** Se puede pulsar "Pagar" */
  readonly canPay = computed(() => PAYABLE.includes(this._phase()) && this.clientSecret() !== null);
  /** Se puede cancelar (aún sin pagar y sin estar pagando) */
  readonly canCancel = computed(() => this._order()?.state === 'pending' && PAYABLE.includes(this._phase()));

  constructor() {
    inject(DestroyRef).onDestroy(() => {
      this.destroyed = true;
      this.controller?.abort();
      this.stopTimer();
    });
  }

  /** Abre el pago de un pedido. Recargar la página llama aquí otra vez y recibe el mismo PaymentIntent. */
  async start(orderId: string): Promise<void> {
    const order = await this.loadOrder(orderId);
    if (!order) return;
    if (order.state !== 'pending') return this.settle(order);
    if (this.secondsLeft() === 0) return this.expire();
    if (order.payment?.state === 'processing') return this.confirm(orderId);

    try {
      this._intent.set(await this.payments.intent(orderId));
      // Rechazada antes de recargar: se ve el aviso, y se puede probar otra
      if (order.payment?.state === 'failed') this.fail(null);
      else this._phase.set('ready');
    } catch (error) {
      this.handleError(error);
    }
  }

  /**
   * Vuelta del banco (3D Secure): Stripe devuelve a /mi-cuenta/compras/:orderId?payment_intent=...&redirect_status=...
   * Sin esos parámetros es un start normal.
   */
  async resume(orderId: string, params: StripeReturnParams): Promise<void> {
    if (!params.payment_intent) return this.start(orderId);
    if (params.redirect_status === 'failed') {
      await this.start(orderId);
      if (this._phase() === 'ready') this.fail('El banco no ha autorizado el pago.');
      return;
    }
    const order = await this.loadOrder(orderId);
    if (!order) return;
    if (order.state === 'paid') return this.settle(order);
    this._phase.set('processing');
    await this.confirm(orderId);
    // Si al final no se completó, el formulario vuelve para reintentar
    if (this._phase() === 'failed' && !this._intent()) await this.loadIntent(orderId);
  }

  /** Paga con lo que hay en el Payment Element. Un segundo clic mientras paga no hace nada. */
  async pay(elements: StripeElements): Promise<void> {
    const order = this._order();
    if (!order || !this.canPay()) return;
    this._phase.set('paying');
    this._error.set(null);
    let result;
    try {
      result = await this.stripe.confirmPayment(elements, `${this.document.location.origin}/mi-cuenta/compras/${order._id}`);
    } catch {
      return this.fail('No hemos podido conectar con la pasarela de pago. Vuelve a intentarlo.');
    }
    if (this.destroyed) return;
    // Tarjeta rechazada, datos incompletos...: Stripe lo dice en español y se puede reintentar
    if (result.error) return this.fail(result.error.message ?? null);
    await this.confirm(order._id);
  }

  /** Vuelve a preguntar a la API por el pago (tras un fallo de red mientras se confirmaba). */
  checkAgain(): Promise<void> {
    const order = this._order();
    return order ? this.confirm(order._id) : Promise.resolve();
  }

  /** Cancela el pedido: sus plazas vuelven a la salida. true si ha ido bien. */
  async cancel(): Promise<boolean> {
    const order = this._order();
    if (!order || !this.canCancel()) return false;
    this._cancelling.set(true);
    this._error.set(null);
    try {
      this.settle(await this.orders.cancel(order._id));
      return true;
    } catch (error) {
      this._error.set(checkoutErrorMessage(error));
      return false;
    } finally {
      this._cancelling.set(false);
    }
  }

  /** La cuenta atrás: cada segundo (setInterval). Al llegar a 0 sin estar pagando, caducado. */
  tick(): void {
    this._now.set(this.clock());
    if (this.secondsLeft() === 0 && PAYABLE.includes(this._phase())) this.expire();
  }

  // ---------- Por dentro ----------

  private async loadOrder(orderId: string): Promise<Order | null> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._phase.set('loading');
    this._error.set(null);
    try {
      const order = await this.orders.find(orderId, controller.signal);
      if (controller.signal.aborted) return null;
      this._order.set(order);
      this._now.set(this.clock());
      this.startTimer();
      return order;
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return null;
      this._error.set(checkoutErrorMessage(error));
      this._phase.set('error');
      return null;
    }
  }

  private async loadIntent(orderId: string): Promise<void> {
    try {
      this._intent.set(await this.payments.intent(orderId));
    } catch (error) {
      this.handleError(error);
    }
  }

  // /confirm, y si el banco aún lo procesa, otra vez a los 2, 4 y 8 s
  private async confirm(orderId: string, attempt = 0): Promise<void> {
    try {
      const order = await this.payments.confirm(orderId);
      if (this.destroyed) return;
      this._order.set(order);
      if (order.state === 'paid') return this.settle(order);
      this._phase.set('processing');
      if (attempt >= this.pollDelays.length) return;
      await new Promise((resolve) => setTimeout(resolve, this.pollDelays[attempt]));
      if (this.destroyed) return;
      return this.confirm(orderId, attempt + 1);
    } catch (error) {
      if (this.destroyed) return;
      // Sin respuesta: no se sabe si se cobró. No se vuelve a pagar: se comprueba (checkAgain)
      if (mightHaveArrived(error)) {
        this._phase.set('processing');
        this._error.set('No hemos podido comprobar el pago. Vuelve a comprobarlo en un momento.');
        return;
      }
      this.handleError(error);
    }
  }

  // Un pedido que ya no está pending: la fase que le toca
  private settle(order: Order): void {
    this._order.set(order);
    this._error.set(null);
    if (order.state === 'paid' || (order.state === 'refunded' && order.paidAt)) this._phase.set('paid');
    else if (order.payment?.state === 'refunded') this.end('refunded', 'PAYMENT_REFUNDED');
    else if (order.state === 'cancelled') this._phase.set('cancelled');
    else this.end('expired', 'ORDER_EXPIRED');
    this.stopTimer();
  }

  private handleError(error: unknown): void {
    switch (errorCode(error)) {
      case 'PAYMENT_FAILED':
      case 'PAYMENT_NOT_COMPLETED':
      case 'PAYMENT_NOT_STARTED':
        return this.fail(checkoutErrorMessage(error));
      case 'PAYMENT_REFUNDED':
        return this.end('refunded', 'PAYMENT_REFUNDED');
      case 'ORDER_EXPIRED':
      case 'PAYMENT_CANCELLED':
        return this.expire();
      case 'ORDER_NOT_PENDING': {
        // Pagado o cerrado mientras tanto (otra pestaña, el webhook): se relee
        const order = this._order();
        if (order) void this.start(order._id);
        return;
      }
    }
    this._error.set(checkoutErrorMessage(error));
    this._phase.set(this._intent() ? 'failed' : 'error');
  }

  private fail(message: string | null): void {
    this._error.set(message ?? 'El banco ha rechazado el pago. Prueba con otra tarjeta.');
    this._phase.set('failed');
  }

  private expire(): void {
    this.end('expired', 'ORDER_EXPIRED');
  }

  private end(phase: 'expired' | 'refunded', code: 'ORDER_EXPIRED' | 'PAYMENT_REFUNDED'): void {
    this._phase.set(phase);
    this._error.set(checkoutCodeMessage(code));
    this.stopTimer();
  }

  private startTimer(): void {
    if (this.timer || this.destroyed) return;
    this.timer = setInterval(() => this.tick(), 1000);
  }

  private stopTimer(): void {
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
  }
}
