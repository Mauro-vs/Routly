import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import { isAbortError } from '../api/api-error';
import { Ticket } from '../checkout/checkout.models';
import { ticketErrorMessage } from './ticket-errors';
import { TicketService } from './ticket.service';

/** El QR de una entrada a pantalla completa (/mi-cuenta/entradas/:ticketId/qr). Uno por página */
@Injectable()
export class TicketQrStore {
  private readonly service = inject(TicketService);
  private controller: AbortController | null = null;

  private readonly _ticket = signal<Ticket | null>(null);
  private readonly _status = signal<'loading' | 'ready' | 'error'>('loading');
  private readonly _error = signal<string | null>(null);

  readonly ticket = this._ticket.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  async load(ticketId: string): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._status.set('loading');
    this._error.set(null);
    try {
      const ticket = await this.service.find(ticketId, controller.signal);
      if (controller.signal.aborted) return;
      this._ticket.set(ticket);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(ticketErrorMessage(error));
      this._status.set('error');
    }
  }
}
