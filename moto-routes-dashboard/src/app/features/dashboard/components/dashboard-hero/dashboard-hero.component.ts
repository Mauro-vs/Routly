import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Departure } from '../../../../core/models/departure.model';
import { ImageSummary } from '../../../../core/models/image.model';
import { formatMoney } from '../../../../shared/utils/format';
import { photoAt, srcsetFor } from '../../../../shared/utils/photo-src';
import { daysUntil, seats, shortDate } from '../../dashboard-format';

/** La próxima salida: la foto de su experiencia y, encima, cuántos días faltan. */
@Component({
  selector: 'app-dashboard-hero',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-hero.component.html',
  styleUrl: './dashboard-hero.component.css',
})
export class DashboardHeroComponent {
  /** La próxima salida programada, o null si no hay ninguna. */
  readonly departure = input.required<Departure | null>();
  /** Momento de la última carga: los días se cuentan desde aquí. */
  readonly loadedAt = input.required<Date>();
  /** La foto de la experiencia. Sin ella, la banda de la marca con sus curvas de nivel. */
  readonly cover = input<ImageSummary | null>(null);

  protected readonly days = computed(() => {
    const departure = this.departure();
    return departure ? daysUntil(departure.startAt, this.loadedAt()) : 0;
  });

  protected readonly photo = computed(() => {
    const url = this.cover()?.url;
    return url ? { src: photoAt(url, 1024), srcset: srcsetFor(url, [640, 1024, 1600]) } : null;
  });

  protected readonly date = shortDate;
  protected readonly seats = seats;
  protected readonly money = formatMoney;
}
