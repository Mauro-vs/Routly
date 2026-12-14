import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopExperience } from '../../../../core/api/shop.models';
import { DifficultyComponent } from '../../../../shared/ui/difficulty/difficulty.component';
import { StarsComponent } from '../../../../shared/ui/stars/stars.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { sceneFor } from '../../../../shared/ui/photo/landscape';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { PhotoFlightDirective } from '../../../../shared/ui/photo-flight/photo-flight.directive';
import { seatsLabel } from '../../../../shared/utils/seats-label';
import { formatHours, formatKm, formatPrice, formatRating, formatShortDate } from '../../../../shared/utils/shop-format';

/** De pie (la foto arriba) en una rejilla, o tumbada (la foto a la izquierda) en una lista */
export type CardLayout = 'grid' | 'row';

/**
 * La tarjeta de una experiencia en el Shop: la foto con su tipo de carretera y su hito kilométrico,
 * el título, el recorrido, la nota, las horas, la dificultad y el anfitrión, y abajo la próxima
 * fecha con sus plazas y el precio desde. Lo que falta no deja hueco. Toda la tarjeta es un enlace al detalle.
 */
@Component({
  selector: 'app-experience-card',
  imports: [RouterLink, PhotoComponent, PhotoFlightDirective, DifficultyComponent, IconComponent, StarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './experience-card.component.html',
  styleUrl: './experience-card.component.css',
  host: { '[class.is-row]': "layout() === 'row'" },
})
export class ExperienceCardComponent {
  readonly experience = input.required<ShopExperience>();
  readonly layout = input<CardLayout>('grid');
  /** El paisaje de su tipo de carretera, si la foto no está o no carga */
  protected readonly scene = computed(() => sceneFor(this.experience().route?.category?.name));

  protected readonly route = computed(() => this.experience().route);
  protected readonly km = computed(() => formatKm(this.route()?.distance ?? 0));
  protected readonly hours = computed(() => formatHours(this.experience().duration));
  protected readonly price = computed(() => formatPrice(this.experience().priceFrom ?? 0));
  protected readonly date = formatShortDate;
  protected readonly rating = formatRating;
  protected readonly seats = computed(() => seatsLabel(this.experience().nextDepartureSeatsLeft));
}
