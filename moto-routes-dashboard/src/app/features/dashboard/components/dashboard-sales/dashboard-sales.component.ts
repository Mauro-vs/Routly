import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { centsToEuros } from '../../../../core/models/sale.model';
import { ChartComponent } from '../../../../shared/components/chart/chart.component';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { formatEuros } from '../../../../shared/utils/format';
import { SalesFigures } from '../../dashboard-kpis';
import { Block } from '../../services/dashboard-insights.store';

/** Las ventas de los seis últimos meses: lo cobrado menos lo reembolsado. */
@Component({
  selector: 'app-dashboard-sales',
  imports: [RouterLink, ChartComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-sales.component.html',
  styleUrl: '../dashboard-card.css',
})
export class DashboardSalesComponent {
  readonly sales = input.required<Block<SalesFigures>>();
  readonly retry = output<void>();

  protected readonly euros = formatEuros;
  protected readonly points = computed(() => {
    const months = this.sales().data?.months ?? [];
    if (months.every((item) => item.netCents === 0)) return [];
    return months.map(({ month, netCents }, index) => ({
      label: month.label,
      fullLabel: index === months.length - 1 ? `${month.fullLabel}, hasta hoy` : month.fullLabel,
      value: centsToEuros(netCents),
    }));
  });
}
