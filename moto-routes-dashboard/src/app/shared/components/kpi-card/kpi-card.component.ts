import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { formatNumber } from '../../utils/format';
import { ChartComponent, ChartPoint } from '../chart/chart.component';
import { SkeletonComponent } from '../skeleton/skeleton.component';

/** Una cifra con su variación y su minigráfica. */
export interface Kpi {
  label: string;
  /** null si no se puede saber: se escribe un guion y el motivo va en `note`. */
  value: string | null;
  unit?: string;
  /** La comparación, ya escrita con su signo. El color solo acompaña: `flat` no lleva. */
  note: string;
  tone: 'up' | 'down' | 'flat';
  /** Los meses anteriores y este. Con menos de dos no hay minigráfica. */
  trend: readonly ChartPoint[];
  format?: (value: number) => string;
}

/**
 * Tarjeta de una cifra que manda (ver .kpi en primitives.css). Sin `kpi`, su hueco mientras carga.
 *
 *   <ui-kpi-card [kpi]="ventas()" />
 */
@Component({
  selector: 'ui-kpi-card',
  imports: [ChartComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './kpi-card.component.html',
  styleUrl: './kpi-card.component.css',
})
export class KpiCardComponent {
  readonly kpi = input.required<Kpi | null>();

  protected readonly number = formatNumber;
}
