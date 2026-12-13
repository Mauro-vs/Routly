import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { isAbortError } from '../api/api-error';
import { ticketErrorMessage } from '../tickets/ticket-errors';
import { HostDeparture } from './guide.models';
import { GuideService } from './guide.service';

/** "Mis salidas" del guía (/guia/salidas), con signals. Uno por página: se carga al entrar */
@Injectable()
export class HostDeparturesStore {
  private readonly service = inject(GuideService);
  private controller: AbortController | null = null;

  private readonly _departures = signal<HostDeparture[]>([]);
  private readonly _capacities = signal<Record<string, number>>({});
  private readonly _status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly _error = signal<string | null>(null);

  readonly departures = this._departures.asReadonly();
  /** Las plazas de cada salida, por su id: llegan después y, si no llegan, la página sigue sin ellas */
  readonly capacities = this._capacities.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly isEmpty = computed(() => this._departures().length === 0);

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
      const departures = await this.service.departures(controller.signal);
      if (controller.signal.aborted) return;
      this._departures.set(departures);
      this._status.set('ready');
      if (departures.length > 0) void this.loadCapacities(controller.signal);
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(ticketErrorMessage(error));
      this._status.set('error');
    }
  }

  private async loadCapacities(signal: AbortSignal): Promise<void> {
    try {
      const capacities = await this.service.capacities(signal);
      if (!signal.aborted) this._capacities.set(capacities);
    } catch {
      // Se enseñan las vendidas, sin la ocupación
    }
  }
}
