import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { SkeletonComponent } from '../../../../shared/ui/skeleton/skeleton.component';
import { formatNumber, formatRating } from '../../../../shared/utils/shop-format';
import { HomeStats } from '../../home.store';

interface Figure {
  label: string;
  value: string;
  unit?: string;
}

/** La franja bajo la portada: Routly en cuatro cifras, sacadas de lo que hay en la tienda. */
@Component({
  selector: 'app-home-stats',
  imports: [SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-stats.component.html',
  styleUrl: './home-stats.component.css',
})
export class HomeStatsComponent {
  readonly stats = input.required<HomeStats>();
  readonly loading = input(false);

  protected readonly placeholders = [1, 2, 3, 4];

  protected readonly figures = computed<Figure[]>(() => {
    const { experiences, destinations, km, rating, partial } = this.stats();
    // Si no están todas cargadas, lo contado es un mínimo: "+1.200"
    const atLeast = (value: number) => `${partial ? '+' : ''}${formatNumber(value)}`;
    const figures: Figure[] = [
      { label: experiences === 1 ? 'Experiencia' : 'Experiencias', value: formatNumber(experiences) },
      { label: destinations === 1 ? 'Destino' : 'Destinos', value: atLeast(destinations) },
      { label: 'De carretera', value: atLeast(km), unit: 'km' },
    ];
    if (rating !== null) figures.push({ label: 'Nota de los riders', value: formatRating(rating), unit: 'de 5' });
    return figures;
  });
}
