import { Injectable, Signal, WritableSignal, computed, inject, signal } from '@angular/core';

import { Experience } from '../../../core/models/experience.model';
import { ImageSummary } from '../../../core/models/image.model';
import { ListPage } from '../../../core/models/list-query.model';
import { Review } from '../../../core/models/review.model';
import { Sale } from '../../../core/models/sale.model';
import { SessionResetService } from '../../../core/services/session-reset.service';
import { SalesFigures } from '../dashboard-kpis';
import { lastMonths, sameDaysLastMonth } from '../dashboard-months';
import { Attendee, DashboardInsightsService } from './dashboard-insights.service';

/** Cuántas opiniones se piden: con ellas salen la nota de cada mes y las últimas. Es el máximo de la API. */
const REVIEWS = 100;
const ORDERS = 5;

/** Un bloque del Dashboard: lo que ha llegado, o que no se ha podido. */
export interface Block<T> {
  status: 'loading' | 'ready' | 'error';
  data: T | null;
}

const LOADING: Block<never> = { status: 'loading', data: null };

/**
 * Las ventas, las opiniones y las experiencias del Dashboard. Va aparte de DashboardStore porque son
 * de otros sitios (las ventas, del servicio de pagos): si uno falla, su bloque lo dice y el resto de
 * la página sigue, sin el aviso global. Al recargar, cada bloque mantiene lo anterior hasta que llega
 * lo nuevo.
 */
@Injectable({ providedIn: 'root' })
export class DashboardInsightsStore {
  private readonly api = inject(DashboardInsightsService);

  private readonly _sales = signal<Block<SalesFigures>>(LOADING);
  private readonly _orders = signal<Block<Sale[]>>(LOADING);
  private readonly _reviews = signal<Block<ListPage<Review>>>(LOADING);
  private readonly _experiences = signal<Block<Experience[]>>(LOADING);
  private readonly _attendees = signal<(Block<Attendee[]> & { departureId: string }) | null>(null);
  /** Sube en cada carga y al cerrar sesión: lo que estuviera en camino ya no se guarda. */
  private generation = 0;

  readonly sales = this._sales.asReadonly();
  readonly orders = this._orders.asReadonly();
  readonly reviews = this._reviews.asReadonly();
  readonly experiences = this._experiences.asReadonly();
  /** La lista de asistentes que se ha pedido ver, o null. */
  readonly attendees = this._attendees.asReadonly();

  /** La foto de cada experiencia, por su `_id`. */
  readonly covers: Signal<ReadonlyMap<string, ImageSummary>> = computed(
    () => new Map((this._experiences().data ?? []).flatMap((item) => (item.coverImage ? [[item._id, item.coverImage] as const] : []))),
  );

  constructor() {
    inject(SessionResetService).register(() => {
      this.generation++;
      for (const block of [this._sales, this._orders, this._reviews, this._experiences]) block.set(LOADING);
      this._attendees.set(null);
    });
  }

  async load(now: Date = new Date()): Promise<void> {
    this.generation++;
    this._attendees.set(null);
    await Promise.all([
      this.fill(this._sales, () => this.loadSales(now)),
      this.fill(this._orders, () => this.api.recentOrders(ORDERS)),
      this.fill(this._reviews, () => this.api.recentReviews(REVIEWS)),
      this.fill(this._experiences, () => this.api.experiences()),
    ]);
  }

  async loadAttendees(departureId: string): Promise<void> {
    const generation = this.generation;
    this._attendees.set({ ...LOADING, departureId });
    const block = await this.api.attendees(departureId).then(
      (data): Block<Attendee[]> => ({ status: 'ready', data }),
      (): Block<Attendee[]> => ({ status: 'error', data: null }),
    );
    if (generation === this.generation) this._attendees.set({ ...block, departureId });
  }

  private async fill<T>(block: WritableSignal<Block<T>>, request: () => Promise<T>): Promise<void> {
    const generation = this.generation;
    if (block().status === 'error') block.set(LOADING);
    const next = await request().then(
      (data): Block<T> => ({ status: 'ready', data }),
      (): Block<T> => ({ status: 'error', data: null }),
    );
    if (generation === this.generation) block.set(next);
  }

  // Las cifras de pagos son de un rango de días: una petición por mes y otra para comparar
  private async loadSales(now: Date): Promise<SalesFigures> {
    const months = lastMonths(now);
    const [sameDays, ...stats] = await Promise.all([
      this.api.salesStats(sameDaysLastMonth(now)),
      ...months.map((month) => this.api.salesStats(month.range)),
    ]);
    return {
      months: months.map((month, index) => ({ month, netCents: stats[index]!.netCents, tickets: stats[index]!.tickets })),
      sameDays: { netCents: sameDays.netCents, tickets: sameDays.tickets },
    };
  }
}
