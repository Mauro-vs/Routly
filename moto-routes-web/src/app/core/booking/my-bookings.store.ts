import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { isAbortError } from '../api/api-error';
import { checkoutErrorMessage } from '../checkout/checkout-errors';
import { MyBooking } from '../checkout/checkout.models';
import { BookingService } from './booking.service';

export type MyBookingsStatus = 'idle' | 'loading' | 'ready' | 'error';

/**
 * "Mis reservas" (Mi cuenta), con signals. Uno por página (en sus providers): se carga al entrar,
 * así se ve siempre el estado de ahora (una reserva recién pagada, una salida ya hecha).
 */
@Injectable()
export class MyBookingsStore {
  private readonly service = inject(BookingService);
  private controller: AbortController | null = null;

  private readonly _bookings = signal<MyBooking[]>([]);
  private readonly _status = signal<MyBookingsStatus>('idle');
  private readonly _error = signal<string | null>(null);

  readonly bookings = this._bookings.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly isEmpty = computed(() => this._bookings().length === 0);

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
      const bookings = await this.service.mine(controller.signal);
      if (controller.signal.aborted) return;
      this._bookings.set(bookings);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(checkoutErrorMessage(error));
      this._status.set('error');
    }
  }
}
