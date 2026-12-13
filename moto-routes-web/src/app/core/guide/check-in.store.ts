import { HttpErrorResponse } from '@angular/common/http';
import { DOCUMENT } from '@angular/common';
import { DestroyRef, Injectable, InjectionToken, computed, inject, signal } from '@angular/core';

import { errorCode, isAbortError } from '../api/api-error';
import { maskDocument } from '../identity/identity';
import { ticketCodeMessage, ticketErrorMessage } from '../tickets/ticket-errors';
import { Attendee, AttendeeList, CheckInCounters, CheckInInput } from './guide.models';
import { GuideService } from './guide.service';

/** Cada cuánto se refresca la lista sola (ms). Un token para los specs */
export const CHECK_IN_POLL_MS = new InjectionToken<number>('CHECK_IN_POLL_MS', { providedIn: 'root', factory: () => 15_000 });
/** La hora: un token para los specs (el QR repetido, la ventana de deshacer) */
export const CHECK_IN_CLOCK = new InjectionToken<() => number>('CHECK_IN_CLOCK', { providedIn: 'root', factory: () => () => Date.now() });

/** El mismo QR leído otra vez en estos ms no cuenta (la cámara lo ve muchas veces seguidas) */
export const SAME_QR_IGNORE_MS = 3_000;
/** Como el servidor: un check-in se deshace en los 10 minutos siguientes */
export const UNDO_WINDOW_MS = 10 * 60 * 1000;

export type CardTone = 'ok' | 'warn' | 'bad';

/** La tarjeta del último intento: verde (dentro), ámbar (ojo) o roja (no vale) */
export interface CheckInCard {
  tone: CardTone;
  title: string;
  detail: string | null;
  /** Para "Deshacer": la entrada que acaba de entrar */
  ticketId: string | null;
}

const VIBRATION: Record<CardTone, number[]> = { ok: [80], warn: [80, 60, 80], bad: [300] };
// Avisos que no son un "no": la entrada existe pero hay que mirarla
const WARN_CODES = ['ALREADY_CHECKED_IN', 'QR_SUPERSEDED', 'CHECKIN_OUT_OF_WINDOW'];

const time = (iso: string) => new Date(iso).toLocaleTimeString('es-ES', { hour: '2-digit', minute: '2-digit' });

/**
 * El check-in de una salida (/guia/salidas/:departureId), con signals. Uno por página.
 *
 *   - la lista de asistentes con su contador, que se refresca tras cada acción, al volver a la
 *     pestaña y cada 15 s
 *   - scan(token): el QR de la cámara (el mismo, 3 s sin contar); checkCode(code): tecleado
 *   - card(): el resultado (verde, ámbar o rojo) con vibración; undo(ticketId) en 10 minutos
 */
@Injectable()
export class CheckInStore {
  private readonly service = inject(GuideService);
  private readonly document = inject(DOCUMENT);
  private readonly now = inject(CHECK_IN_CLOCK);
  private controller: AbortController | null = null;
  private lastScan: { token: string; at: number } | null = null;

  private readonly _departureId = signal<string | null>(null);
  private readonly _list = signal<AttendeeList | null>(null);
  private readonly _status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly _error = signal<string | null>(null);
  private readonly _card = signal<CheckInCard | null>(null);
  private readonly _busy = signal(false);
  private readonly _query = signal('');
  // Para que "Deshacer" de las filas caduque solo
  private readonly _tick = signal(0);

  readonly list = this._list.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly card = this._card.asReadonly();
  readonly busy = this._busy.asReadonly();
  readonly query = this._query.asReadonly();
  readonly counters = computed<CheckInCounters>(() => this._list()?.counters ?? { checkedIn: 0, valid: 0, sold: 0 });
  /** Los asistentes que casan con la búsqueda (nombre, código o los 4 últimos del documento) */
  readonly attendees = computed(() => {
    const query = this._query().trim().toLowerCase();
    const all = this._list()?.attendees ?? [];
    if (!query) return all;
    return all.filter((one) => [one.fullName, one.code, one.documentLast4].some((value) => value?.toLowerCase().includes(query)));
  });

  constructor() {
    const poll = inject(CHECK_IN_POLL_MS);
    const timer = setInterval(() => {
      this._tick.update((tick) => tick + 1);
      void this.refresh();
    }, poll);
    const onVisible = () => {
      if (this.document.visibilityState === 'visible') void this.refresh();
    };
    this.document.addEventListener('visibilitychange', onVisible);
    inject(DestroyRef).onDestroy(() => {
      clearInterval(timer);
      this.document.removeEventListener('visibilitychange', onVisible);
      this.controller?.abort();
    });
  }

  async load(departureId: string): Promise<void> {
    this._departureId.set(departureId);
    this._list.set(null);
    this._card.set(null);
    this._status.set('loading');
    await this.refresh();
  }

  /** Vuelve a pedir la lista (sin borrar lo que se ve) */
  async refresh(): Promise<void> {
    const departureId = this._departureId();
    if (!departureId) return;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    try {
      const list = await this.service.attendees(departureId, controller.signal);
      if (controller.signal.aborted) return;
      this._list.set(list);
      this._error.set(null);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(ticketErrorMessage(error));
      // Si ya había lista, se queda: el error sale encima
      if (!this._list()) this._status.set('error');
    }
  }

  setQuery(query: string): void {
    this._query.set(query);
  }

  /** Un QR de la cámara. El mismo en menos de 3 s no cuenta; mientras se comprueba otro, tampoco */
  async scan(token: string): Promise<void> {
    const at = this.now();
    if (this.lastScan && this.lastScan.token === token && at - this.lastScan.at < SAME_QR_IGNORE_MS) return;
    if (this._busy()) return;
    this.lastScan = { token, at };
    await this.checkIn({ token });
  }

  /** Un código tecleado ("rtl-tkt-261209-ab12c" vale igual) */
  async checkCode(code: string): Promise<boolean> {
    const ticketCode = code.trim().toUpperCase();
    if (!ticketCode) return false;
    return this.checkIn({ ticketCode });
  }

  /** Se puede deshacer el check-in de esta fila (dentro y hace menos de 10 minutos) */
  canUndo(attendee: Attendee): boolean {
    this._tick();
    return attendee.state === 'checked_in' && !!attendee.checkedInAt && this.now() - new Date(attendee.checkedInAt).getTime() < UNDO_WINDOW_MS;
  }

  async undo(ticketId: string): Promise<void> {
    this._busy.set(true);
    try {
      const result = await this.service.undo(ticketId);
      this.patchCounters(result.counters);
      this.show({ tone: 'warn', title: 'Check-in deshecho', detail: `${result.ticket.code} vuelve a estar por entrar.`, ticketId: null });
    } catch (error) {
      this.show({ tone: 'bad', title: 'No se ha podido deshacer', detail: ticketErrorMessage(error), ticketId: null });
    } finally {
      this._busy.set(false);
      await this.refresh();
    }
  }

  dismiss(): void {
    this._card.set(null);
  }

  private async checkIn(input: CheckInInput): Promise<boolean> {
    this._busy.set(true);
    try {
      const result = await this.service.checkIn(input);
      this.patchCounters(result.counters);
      const holder = result.ticket.holder;
      const document = holder?.documentType ? ` · ${maskDocument(holder.documentType, holder.documentLast4)}` : '';
      const other = result.experience.departureId !== this._departureId();
      this.show(
        other
          ? { tone: 'warn', title: 'Dentro, pero es de otra salida', detail: `${holder?.fullName ?? result.ticket.code}${document} · ${result.experience.title ?? ''}`, ticketId: result.ticket._id }
          : { tone: 'ok', title: holder?.fullName ?? 'Dentro', detail: `Dentro${document}. Comprueba su documento.`, ticketId: result.ticket._id },
      );
      return true;
    } catch (error) {
      this.show(this.failure(error));
      return false;
    } finally {
      this._busy.set(false);
      await this.refresh();
    }
  }

  private failure(error: unknown): CheckInCard {
    const code = errorCode(error);
    const body = error instanceof HttpErrorResponse ? (error.error as Record<string, unknown> | null) : null;
    if (code === 'ALREADY_CHECKED_IN') {
      const name = (body?.['holder'] as { fullName?: string } | undefined)?.fullName;
      const at = body?.['checkedInAt'] as string | undefined;
      return { tone: 'warn', title: 'Ya ha entrado', detail: [name, at ? `a las ${time(at)}` : null].filter(Boolean).join(' ') || null, ticketId: null };
    }
    if (code && WARN_CODES.includes(code)) return { tone: 'warn', title: 'Ojo', detail: ticketCodeMessage(code), ticketId: null };
    return { tone: 'bad', title: 'No vale', detail: ticketErrorMessage(error), ticketId: null };
  }

  private show(card: CheckInCard): void {
    this._card.set(card);
    this.document.defaultView?.navigator.vibrate?.(VIBRATION[card.tone]);
  }

  // El contador, al momento (la lista llega con el refresco)
  private patchCounters(counters: CheckInCounters): void {
    this._list.update((list) => (list ? { ...list, counters } : list));
  }
}
