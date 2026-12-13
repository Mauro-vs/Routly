import { Injectable, computed, inject, signal } from '@angular/core';

import { ApiError } from '../../../core/models/api-error.model';
import { Sale, SalesFilters, SalesStats } from '../../../core/models/sale.model';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { NotificationService } from '../../../core/services/notification.service';
import { SalesService } from './sales.service';

export const SALES_PAGE_SIZE = 20;

export const EMPTY_FILTERS: SalesFilters = { state: '', q: '', from: '', to: '' };

/** Hoy y hace 29 días (30 en total), en la hora local, como AAAA-MM-DD */
export function lastDays(days: number, today: Date = new Date()): Pick<SalesFilters, 'from' | 'to'> {
  const iso = (date: Date) =>
    `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
  const from = new Date(today);
  from.setDate(from.getDate() - (days - 1));
  return { from: iso(from), to: iso(today) };
}

/**
 * El estado del listado de ventas: filtros, página, filas, total y cifras. Las cifras solo
 * dependen del rango de días: cambiar el estado o el texto no las vuelve a pedir. Una respuesta
 * que llega tarde (otro filtro ya pedido después) se descarta.
 */
@Injectable({ providedIn: 'root' })
export class SalesStore {
  private readonly service = inject(SalesService);
  private readonly errors = inject(ErrorHandlerService);
  private readonly notifications = inject(NotificationService);

  readonly pageSize = SALES_PAGE_SIZE;
  readonly filters = signal<SalesFilters>(EMPTY_FILTERS);
  readonly page = signal(1);

  private readonly _rows = signal<Sale[]>([]);
  private readonly _total = signal(0);
  private readonly _stats = signal<SalesStats | null>(null);
  private readonly _status = signal<'idle' | 'loading' | 'ready' | 'error'>('idle');
  private readonly _error = signal<ApiError | null>(null);
  private readonly _exporting = signal(false);
  private request = 0;
  private statsKey = '';

  readonly rows = this._rows.asReadonly();
  readonly total = this._total.asReadonly();
  readonly stats = this._stats.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly exporting = this._exporting.asReadonly();
  readonly hasFilters = computed(() => Object.values(this.filters()).some(Boolean));

  /** Cambia los filtros (vuelve a la primera página) y carga */
  setFilters(changes: Partial<SalesFilters>): Promise<void> {
    this.filters.update((current) => ({ ...current, ...changes }));
    this.page.set(1);
    return this.load();
  }

  setPage(page: number): Promise<void> {
    this.page.set(page);
    return this.load();
  }

  async load(): Promise<void> {
    const request = ++this.request;
    const filters = this.filters();
    const key = `${filters.from}|${filters.to}`;
    const needsStats = key !== this.statsKey || !this._stats();
    this._status.set('loading');
    try {
      const [list, stats] = await Promise.all([
        this.service.list(filters, this.page(), this.pageSize),
        needsStats ? this.service.stats(filters) : Promise.resolve(this._stats()),
      ]);
      if (request !== this.request) return;
      this._rows.set(list.items);
      this._total.set(list.total);
      this._stats.set(stats);
      this.statsKey = key;
      this._error.set(null);
      this._status.set('ready');
    } catch (error) {
      if (request !== this.request) return;
      this._error.set(this.errors.handle(error, { pageLoad: true }));
      this._status.set('error');
    }
  }

  /** Descarga el CSV con los filtros de ahora */
  async exportCsv(): Promise<void> {
    if (this._exporting()) return;
    this._exporting.set(true);
    try {
      const { blob, filename } = await this.service.exportCsv(this.filters());
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = filename ?? 'ventas.csv';
      link.click();
      setTimeout(() => URL.revokeObjectURL(url));
      void this.notifications.success('CSV descargado.');
    } catch (error) {
      this.errors.handle(error);
    } finally {
      this._exporting.set(false);
    }
  }
}
