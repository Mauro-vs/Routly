import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';

import { creditFor } from '../../../core/photos/photo-credit';
import { photoAt } from '../../utils/photo-src';
import { IconComponent } from '../icon/icon.component';

/** Lo que se espera a que se deje de escribir antes de pedir la foto. */
const DELAY = 400;

function isHttps(text: string): boolean {
  return URL.canParse(text) && new URL(text).protocol === 'https:';
}

/**
 * Cómo se verá la foto de una dirección, antes de guardarla: la imagen, si no carga, su crédito (si es
 * una de las del seed) y un aviso si falta el texto alternativo. Sin una dirección https no pinta nada.
 *
 *   <ui-image-preview [url]="form.value.url" [alt]="form.value.alt" />
 */
@Component({
  selector: 'ui-image-preview',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './image-preview.component.html',
  styleUrl: './image-preview.component.css',
})
export class ImagePreviewComponent {
  readonly url = input.required<string>();
  readonly alt = input('');

  /** La dirección que se enseña: la escrita, cuando se deja de escribir. */
  protected readonly shown = signal<string | null>(null);
  protected readonly state = signal<'loading' | 'ready' | 'failed'>('loading');
  protected readonly src = computed(() => photoAt(this.shown() ?? '', 640));
  protected readonly credit = computed(() => creditFor(this.shown()));
  protected readonly noAlt = computed(() => this.alt().trim() === '');

  constructor() {
    let first = true;
    effect((onCleanup) => {
      const url = this.url().trim();
      const show = (): void => {
        this.state.set('loading');
        this.shown.set(isHttps(url) ? url : null);
      };
      // La que ya estaba guardada se ve desde el principio
      if (first) {
        first = false;
        show();
        return;
      }
      const timer = setTimeout(show, DELAY);
      onCleanup(() => clearTimeout(timer));
    });
  }
}
