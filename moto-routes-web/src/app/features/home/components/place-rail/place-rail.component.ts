import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CarouselComponent } from '../../../../shared/ui/carousel/carousel.component';
import { RevealDirective } from '../../../../shared/ui/reveal/reveal.directive';

/**
 * Un carril del Home (la lista): su cabecera, el enlace a ver todas y un carrusel con las tarjetas
 * que se le pongan dentro. Sin elementos no se pinta: quien lo usa no lo pone.
 */
@Component({
  selector: 'app-place-rail',
  imports: [RouterLink, CarouselComponent, RevealDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './place-rail.component.html',
  styleUrl: './place-rail.component.css',
  host: { '[attr.aria-labelledby]': 'headingId()' },
})
export class PlaceRailComponent {
  /** El sobretítulo: de qué va la sección en dos palabras */
  readonly over = input.required<string>();
  readonly title = input.required<string>();
  readonly allLabel = input('Ver todas');
  /** El id del título (y de la sección, en el Home) */
  readonly headingId = input.required<string>();
}
