import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/components/error-state/error-state.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { Kpi, KpiCardComponent } from '../../../../shared/components/kpi-card/kpi-card.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { StatItem } from '../../../../shared/components/stat-strip/stat-strip.component';
import { formatMoney, formatNumber } from '../../../../shared/utils/format';
import { DashboardActivityComponent } from '../../components/dashboard-activity/dashboard-activity.component';
import { DashboardAgendaComponent } from '../../components/dashboard-agenda/dashboard-agenda.component';
import { DashboardAttendeesComponent } from '../../components/dashboard-attendees/dashboard-attendees.component';
import {
  DashboardCatalogComponent,
  MonthTotal,
} from '../../components/dashboard-catalog/dashboard-catalog.component';
import { DashboardHeroComponent } from '../../components/dashboard-hero/dashboard-hero.component';
import { DashboardOccupancyComponent } from '../../components/dashboard-occupancy/dashboard-occupancy.component';
import { DashboardSalesComponent } from '../../components/dashboard-sales/dashboard-sales.component';
import { occupancyKpi, ratingKpi, salesKpis } from '../../dashboard-kpis';
import { lastMonths } from '../../dashboard-months';
import { DashboardInsightsStore } from '../../services/dashboard-insights.store';
import { DashboardStore } from '../../services/dashboard.store';

const timeFormat = new Intl.DateTimeFormat('es-ES', { hour: '2-digit', minute: '2-digit' });

/**
 * Dashboard: las cifras del mes, las ventas y la ocupación, la próxima salida, la agenda con la
 * actividad reciente y el catálogo. Las rutas y las salidas salen de los listados de la API (no hay un
 * endpoint de estadísticas); las ventas, del servicio de pagos, y van en DashboardInsightsStore:
 * si pagos no responde, el resto de la página se ve igual.
 *
 * La página carga y elige qué se ve (error, esqueleto, vacío o el contenido); cada bloque
 * es un componente de components/ que recibe sus datos ya calculados.
 */
@Component({
  selector: 'app-dashboard',
  imports: [
    RouterLink,
    DashboardActivityComponent,
    DashboardAgendaComponent,
    DashboardAttendeesComponent,
    DashboardCatalogComponent,
    DashboardHeroComponent,
    DashboardOccupancyComponent,
    DashboardSalesComponent,
    EmptyStateComponent,
    ErrorStateComponent,
    IconComponent,
    KpiCardComponent,
    PageHeaderComponent,
    SkeletonComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard.component.html',
  styleUrl: './dashboard.component.css',
})
export class DashboardComponent {
  protected readonly store = inject(DashboardStore);
  protected readonly insights = inject(DashboardInsightsStore);

  protected readonly showSkeleton = computed(() => this.store.loading() && !this.store.loaded());
  /** El error de la carga (o null): el recuadro de error cuenta el motivo. */
  protected readonly loadFailed = computed(
    () => (!this.store.loaded() && !this.store.loading() && this.store.error()) || null,
  );

  protected readonly subtitle = computed(() =>
    this.store.loaded()
      ? `Datos de las ${timeFormat.format(this.store.loadedAt())}.`
      : 'Rutas y salidas de un vistazo.',
  );

  protected readonly nextDeparture = computed(() => this.store.nextDepartures()[0] ?? null);

  protected readonly nextCover = computed(
    () => this.insights.covers().get(this.nextDeparture()?.experienceId ?? '') ?? null,
  );

  /** Ventas, entradas, ocupación y nota. null mientras sus datos no han llegado. */
  protected readonly kpis = computed<(Kpi | null)[]>(() => {
    const { sales, reviews, experiences } = this.insights;
    const months = lastMonths(this.store.loadedAt());
    const waiting = reviews().status === 'loading' || experiences().status === 'loading';
    return [
      ...(sales().status === 'loading' ? [null, null] : salesKpis(sales().data)),
      this.store.loaded() ? occupancyKpi(this.store.upcoming(), this.store.departures(), months) : null,
      waiting ? null : ratingKpi(experiences().data, reviews().data?.items ?? null, reviews().data?.total ?? 0, months),
    ];
  });

  protected readonly months = computed<MonthTotal[]>(() =>
    this.store.byMonth().map(({ label, fullLabel, values }) => ({
      label,
      fullLabel,
      total: values.scheduled + values.completed + values.cancelled,
    })),
  );

  protected readonly stats = computed<StatItem[]>(() => {
    const price = this.store.averagePrice();
    const total = this.store.total();
    return [
      { label: `en ${total} rutas`, value: formatNumber(this.store.totalDistance()), unit: 'km' },
      {
        label: 'rutas activas',
        value: String(this.store.active()),
        unit: `de ${total}`,
        share: total > 0 ? this.store.active() / total : 0,
      },
      { label: 'plazas ofertadas', value: formatNumber(this.store.upcomingSeats()) },
      { label: 'precio medio', value: price === null ? '–' : formatMoney(price) },
    ];
  });

  constructor() {
    this.reload();
  }

  protected reload(): void {
    void this.store.load();
    void this.insights.load();
  }
}
