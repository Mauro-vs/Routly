import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopExperience } from '../../../../core/api/shop.models';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { sceneFor } from '../../../../shared/ui/photo/landscape';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { formatKm, formatPrice, formatTime } from '../../../../shared/utils/shop-format';

/** Con estas plazas o menos, la etiqueta avisa */
const FEW_SEATS = 3;

const DAY = new Intl.DateTimeFormat('es-ES', { day: 'numeric' });
const MONTH = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const WEEKDAY = new Intl.DateTimeFormat('es-ES', { weekday: 'short' });

/**
 * Las próximas salidas, como el tablón de salidas de una estación: una fila por experiencia, de la
 * más próxima a la más lejana, con su foto, la fecha en grande, el recorrido, los km, las plazas que
 * quedan (llegan un poco después que lo demás) y el precio. Cada fila lleva a su detalle.
 */
@Component({
  selector: 'app-departures-board',
  imports: [RouterLink, IconComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './departures-board.component.html',
  styleUrl: './departures-board.component.css',
})
export class DeparturesBoardComponent {
  readonly experiences = input.required<ShopExperience[]>();
  /** Las plazas de cada próxima salida, por el slug de la experiencia. Sin dato, sin etiqueta */
  readonly seatsLeft = input<Record<string, number>>({});

  protected readonly scene = sceneFor;

  protected seats(slug: string): { text: string; tone: 'lime' | 'warn' | 'danger' } | null {
    const left = this.seatsLeft()[slug];
    if (left === undefined) return null;
    if (left <= 0) return { text: 'Completa', tone: 'danger' };
    if (left <= FEW_SEATS) return { text: left === 1 ? 'Queda 1' : `Quedan ${left}`, tone: 'warn' };
    return { text: `${left} plazas`, tone: 'lime' };
  }

  protected readonly day = (iso: string) => DAY.format(new Date(iso));
  protected readonly month = (iso: string) => MONTH.format(new Date(iso)).replace('.', '');
  protected readonly weekday = (iso: string) => WEEKDAY.format(new Date(iso)).replace('.', '');
  protected readonly time = formatTime;
  protected readonly km = formatKm;
  protected readonly price = formatPrice;
}
