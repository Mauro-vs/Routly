import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { Params, RouterLink } from '@angular/router';

import { SceneKind } from '../../../../shared/ui/photo/landscape';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';

/**
 * Qué se enseña: `town`, un destino, con la placa blanca de entrada a la población; `route`, un tipo
 * de carretera, con una tarjeta más alta.
 */
export type PlaceKind = 'town' | 'route';

/**
 * Una tarjeta del Home: la foto del sitio y, encima, su nombre y cuántas experiencias tiene. Toda la
 * tarjeta es un enlace al Shop filtrado.
 */
@Component({
  selector: 'app-place-card',
  imports: [RouterLink, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './place-card.component.html',
  styleUrl: './place-card.component.css',
})
export class PlaceCardComponent {
  readonly name = input.required<string>();
  readonly count = input.required<number>();
  readonly text = input<string | null>(null);
  readonly photo = input<string | null>(null);
  readonly seed = input.required<string>();
  readonly scene = input<SceneKind | null>(null);
  readonly kind = input.required<PlaceKind>();
  /** El filtro del Shop al que lleva: { categoria: 'montana-1a2b' } */
  readonly queryParams = input.required<Params>();

  protected readonly countLabel = computed(() => `${this.count()} ${this.count() === 1 ? 'experiencia' : 'experiencias'}`);
}
