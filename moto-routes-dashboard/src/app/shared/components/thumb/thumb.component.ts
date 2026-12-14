import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';

import { photoAt } from '../../utils/photo-src';
import { IconComponent } from '../icon/icon.component';
import { IconName } from '../icon/icons.generated';

/**
 * La miniatura de un registro en una lista, con el corte inclinado del logo. Pide la foto pequeña y,
 * si no hay o no carga, se ve el icono de su colección. Es decorativa: el nombre va escrito al lado.
 *
 *   <ui-thumb [src]="ruta.coverImage?.url" icon="path" />
 */
@Component({
  selector: 'ui-thumb',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    @if (photo(); as photo) {
      <img [src]="photo" alt="" loading="lazy" decoding="async" width="60" height="44" (error)="failed.set(true)" />
    } @else {
      <ui-icon [name]="icon()" />
    }
  `,
  styleUrl: './thumb.component.css',
  host: { 'aria-hidden': 'true' },
})
export class ThumbComponent {
  readonly src = input<string | null | undefined>(null);
  readonly icon = input<IconName>('image');

  protected readonly failed = signal(false);
  /** A 160 px: se enseña a 60, y hay pantallas con más del doble de densidad. */
  protected readonly photo = computed(() => {
    const src = this.src();
    return src && !this.failed() ? photoAt(src, 160) : null;
  });

  constructor() {
    // Otra foto, otra oportunidad de cargar
    effect(() => {
      this.src();
      this.failed.set(false);
    });
  }
}
