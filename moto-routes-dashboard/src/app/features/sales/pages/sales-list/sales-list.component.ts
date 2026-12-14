import { ChangeDetectionStrategy, Component, DestroyRef, OnInit, computed, inject } from '@angular/core';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ORDER_STATES, OrderState, PAYMENT_STATES, Sale, SalesFilters, centsToEuros } from '../../../../core/models/sale.model';
import { ChartComponent, ChartPoint } from '../../../../shared/components/chart/chart.component';
import { DataTableComponent, TableCellDirective, TableColumn } from '../../../../shared/components/data-table/data-table.component';
import { EmptyStateComponent } from '../../../../shared/components/empty-state/empty-state.component';
import { ErrorStateComponent } from '../../../../shared/components/error-state/error-state.component';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { PageHeaderComponent } from '../../../../shared/components/page-header/page-header.component';
import { PaginationComponent } from '../../../../shared/components/pagination/pagination.component';
import { SegmentOption, SegmentedComponent } from '../../../../shared/components/segmented/segmented.component';
import { StatItem, StatStripComponent } from '../../../../shared/components/stat-strip/stat-strip.component';
import { formatDateTime, formatEuros, formatMoney, formatNumber } from '../../../../shared/utils/format';
import { EMPTY_FILTERS, SalesStore, lastDays } from '../../services/sales.store';

const COLUMNS: readonly TableColumn[] = [
  { key: 'order', header: 'Pedido', wide: true },
  { key: 'what', header: 'Experiencias' },
  { key: 'date', header: 'Fecha' },
  { key: 'total', header: 'Total', align: 'end' },
  { key: 'state', header: 'Estado', plain: true },
];

type Period = 'all' | '30' | 'month' | 'year' | 'custom';

const PERIODS: readonly SegmentOption<Period>[] = [
  { value: 'all', label: 'Todo' },
  { value: '30', label: '30 días' },
  { value: 'month', label: 'Este mes' },
  { value: 'year', label: 'Este año' },
];

/** Los filtros en la URL, en español como en el resto del panel */
const QUERY = { state: 'estado', q: 'buscar', from: 'desde', to: 'hasta' } as const;

const iso = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;

/** Los días de cada periodo, contando hoy */
export function periodRange(period: Period, today: Date = new Date()): Pick<SalesFilters, 'from' | 'to'> {
  switch (period) {
    case '30':
      return lastDays(30, today);
    case 'month':
      return { from: iso(new Date(today.getFullYear(), today.getMonth(), 1)), to: iso(today) };
    case 'year':
      return { from: iso(new Date(today.getFullYear(), 0, 1)), to: iso(today) };
    default:
      return { from: '', to: '' };
  }
}

const euros = (cents: number) => formatMoney(centsToEuros(cents));

/**
 * Las ventas (servicio de pagos): las cifras de lo cobrado en el periodo, el listado de pedidos
 * con filtros (estado, periodo y buscar por código, nombre o correo) y el CSV con los mismos
 * filtros. Cada pedido abre su detalle, donde se reembolsa. Los filtros viven en la URL.
 */
@Component({
  selector: 'app-sales-list',
  imports: [
    RouterLink,
    ChartComponent,
    DataTableComponent,
    TableCellDirective,
    EmptyStateComponent,
    ErrorStateComponent,
    IconComponent,
    PageHeaderComponent,
    PaginationComponent,
    SegmentedComponent,
    StatStripComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './sales-list.component.html',
  styleUrl: './sales-list.component.css',
})
export class SalesListComponent implements OnInit {
  protected readonly store = inject(SalesStore);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private searchTimer: ReturnType<typeof setTimeout> | undefined;

  protected readonly columns = COLUMNS;
  protected readonly periods = PERIODS;
  protected readonly orderStates = ORDER_STATES;
  protected readonly paymentStates = PAYMENT_STATES;
  protected readonly stateOptions = Object.entries(ORDER_STATES) as [OrderState, { label: string }][];
  protected readonly euros = euros;
  protected readonly wholeEuros = formatEuros;
  protected readonly dateTime = formatDateTime;
  protected readonly rowKey = (sale: Sale) => sale._id;
  protected readonly isClosed = (sale: Sale) => sale.state === 'expired' || sale.state === 'cancelled';

  protected readonly period = computed<Period>(() => {
    const { from, to } = this.store.filters();
    const match = PERIODS.find((option) => {
      const range = periodRange(option.value);
      return range.from === from && range.to === to;
    });
    return match?.value ?? 'custom';
  });

  protected readonly loaded = computed(() => this.store.status() === 'ready' || (this.store.status() === 'loading' && this.store.stats() !== null));

  protected readonly statItems = computed<StatItem[]>(() => {
    const stats = this.store.stats();
    if (!stats) return [];
    return [
      { label: 'Cobrado', value: euros(stats.grossCents), note: `${formatNumber(stats.orders)} ${stats.orders === 1 ? 'pedido' : 'pedidos'}` },
      { label: 'Reembolsado', value: euros(stats.refundedCents), note: `en ${formatNumber(stats.refundedOrders)} ${stats.refundedOrders === 1 ? 'pedido' : 'pedidos'}` },
      { label: 'Neto', value: euros(stats.netCents), share: stats.grossCents ? stats.netCents / stats.grossCents : undefined },
      { label: 'Entradas', value: formatNumber(stats.tickets), note: 'vendidas' },
      { label: 'Pedido medio', value: euros(stats.averageCents) },
    ];
  });

  /** El neto de cada día, los 14 últimos con ventas */
  protected readonly byDay = computed<ChartPoint[]>(() =>
    (this.store.stats()?.byDay ?? []).slice(-14).map((day) => ({
      label: new Intl.DateTimeFormat('es-ES', { day: 'numeric', month: 'short' }).format(new Date(`${day.date}T12:00:00`)),
      value: centsToEuros(day.netCents),
    })),
  );

  protected readonly subtitle = computed(() => {
    const total = this.store.total();
    if (this.store.status() !== 'ready') return 'Los pedidos de la web, sus cobros y sus reembolsos.';
    return `${formatNumber(total)} ${total === 1 ? 'pedido' : 'pedidos'}${this.store.hasFilters() ? ' con estos filtros' : ''}.`;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => clearTimeout(this.searchTimer));
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const state = params.get(QUERY.state) ?? '';
    this.store.filters.set({
      ...EMPTY_FILTERS,
      state: state in ORDER_STATES ? (state as OrderState) : '',
      q: params.get(QUERY.q) ?? '',
      from: params.get(QUERY.from) ?? '',
      to: params.get(QUERY.to) ?? '',
    });
    this.store.page.set(Math.max(1, Number(params.get('pagina')) || 1));
    void this.store.load();
  }

  protected setPeriod(period: Period): void {
    void this.apply(periodRange(period));
  }

  protected setDay(field: 'from' | 'to', value: string): void {
    void this.apply({ [field]: value });
  }

  protected setState(value: string): void {
    void this.apply({ state: value as OrderState | '' });
  }

  /** El buscador espera a que se deje de escribir */
  protected search(value: string): void {
    clearTimeout(this.searchTimer);
    this.searchTimer = setTimeout(() => void this.apply({ q: value.trim() }), 300);
  }

  protected clearFilters(): void {
    void this.apply(EMPTY_FILTERS);
  }

  protected setPage(page: number): void {
    void this.store.setPage(page).then(() => this.syncUrl());
  }

  private async apply(changes: Partial<SalesFilters>): Promise<void> {
    await this.store.setFilters(changes);
    this.syncUrl();
  }

  private syncUrl(): void {
    const filters = this.store.filters();
    const page = this.store.page();
    void this.router.navigate([], {
      relativeTo: this.route,
      replaceUrl: true,
      queryParams: {
        [QUERY.state]: filters.state || null,
        [QUERY.q]: filters.q || null,
        [QUERY.from]: filters.from || null,
        [QUERY.to]: filters.to || null,
        pagina: page > 1 ? page : null,
      },
    });
  }
}
