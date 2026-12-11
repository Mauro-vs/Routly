import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { isAbortError } from '../api/api-error';
import { HolderInput, Ticket } from '../checkout/checkout.models';
import { ticketErrorMessage } from './ticket-errors';
import { TicketService, TicketsWhen } from './ticket.service';

export type MyTicketsStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Hasta cuándo se puede cambiar el titular: 24 h antes de la salida (como el servidor) */
export const HOLDER_CHANGE_UNTIL_MS = 24 * 60 * 60 * 1000;

/** Se puede cambiar el titular de una entrada ahora: la compré yo, sin usar y a más de 24 h */
export function canChangeHolder(ticket: Ticket, now = Date.now()): boolean {
  return ticket.boughtByMe && ['pending_payment', 'valid'].includes(ticket.state) && new Date(ticket.startAt).getTime() - now > HOLDER_CHANGE_UNTIL_MS;
}

/**
 * "Mis entradas" (Mi cuenta), con signals: las próximas o las pasadas. Sustituye a MyBookingsStore.
 * Uno por página (en sus providers): se carga al entrar, así se ve siempre el estado de ahora.
 */
@Injectable()
export class MyTicketsStore {
  private readonly service = inject(TicketService);
  private controller: AbortController | null = null;

  private readonly _tickets = signal<Ticket[]>([]);
  private readonly _when = signal<TicketsWhen>('upcoming');
  private readonly _status = signal<MyTicketsStatus>('idle');
  private readonly _error = signal<string | null>(null);
  private readonly _changing = signal<string | null>(null);
  private readonly _changeError = signal<string | null>(null);

  readonly tickets = this._tickets.asReadonly();
  readonly when = this._when.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  /** La entrada a la que se está cambiando el titular */
  readonly changing = this._changing.asReadonly();
  readonly changeError = this._changeError.asReadonly();
  readonly isEmpty = computed(() => this._tickets().length === 0);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  async load(when: TicketsWhen = this._when()): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._when.set(when);
    this._status.set('loading');
    this._error.set(null);
    try {
      const tickets = await this.service.mine(when, controller.signal);
      if (controller.signal.aborted) return;
      this._tickets.set(tickets);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(ticketErrorMessage(error));
      this._status.set('error');
    }
  }

  /** Cambia el titular. true si ha ido bien (la entrada, con su QR nuevo, sustituye a la vieja) */
  async changeHolder(ticketId: string, holder: HolderInput): Promise<boolean> {
    this._changing.set(ticketId);
    this._changeError.set(null);
    try {
      const updated = await this.service.changeHolder(ticketId, holder);
      this._tickets.update((tickets) => tickets.map((ticket) => (ticket._id === ticketId ? updated : ticket)));
      return true;
    } catch (error) {
      this._changeError.set(ticketErrorMessage(error));
      return false;
    } finally {
      this._changing.set(null);
    }
  }

  clearChangeError(): void {
    this._changeError.set(null);
  }
}
