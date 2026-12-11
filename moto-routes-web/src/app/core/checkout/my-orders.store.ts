import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { isAbortError } from '../api/api-error';
import { checkoutErrorMessage } from './checkout-errors';
import { Order } from './checkout.models';
import { OrderService } from './order.service';

export type MyOrdersStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * "Mis compras" (Mi cuenta), con signals: mis pedidos, del más reciente al más antiguo. Uno por
 * página (en sus providers): se carga al entrar. El detalle de uno es CheckoutStore (que también
 * reanuda el pago si sigue pendiente).
 */
@Injectable()
export class MyOrdersStore {
  private readonly service = inject(OrderService);
  private controller: AbortController | null = null;

  private readonly _orders = signal<Order[]>([]);
  private readonly _status = signal<MyOrdersStatus>('idle');
  private readonly _error = signal<string | null>(null);

  readonly orders = this._orders.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly isEmpty = computed(() => this._orders().length === 0);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  async load(): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._status.set('loading');
    this._error.set(null);
    try {
      const orders = await this.service.mine(1, controller.signal);
      if (controller.signal.aborted) return;
      this._orders.set(orders);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(checkoutErrorMessage(error));
      this._status.set('error');
    }
  }
}
