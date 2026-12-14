import { ChangeDetectionStrategy, Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';

import { creditFor } from '../../../core/photos/photo-credit';
import { srcsetFor } from '../../utils/photo-src';
import { IconComponent } from '../icon/icon.component';

export interface ViewerPhoto {
  url: string;
  alt?: string | null;
}

/**
 * El visor de fotos a pantalla completa: un <dialog> modal (el foco queda dentro y Esc lo cierra; al
 * cerrar, el foco vuelve a donde estaba), con anterior y siguiente en botones y con las flechas, el
 * contador y el crédito de las fotos del seed.
 *
 *   <ui-photo-viewer #viewer label="Fotos de Costa Brava" [photos]="images()" />
 *   <button (click)="viewer.open(0)">…</button>
 */
@Component({
  selector: 'ui-photo-viewer',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './photo-viewer.component.html',
  styleUrl: './photo-viewer.component.css',
})
export class PhotoViewerComponent {
  readonly photos = input.required<readonly ViewerPhoto[]>();
  /** El nombre del diálogo. */
  readonly label = input.required<string>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly index = signal(-1);
  protected readonly current = computed(() => this.photos()[this.index()] ?? null);
  protected readonly srcset = computed(() => srcsetFor(this.current()?.url ?? '', [1024, 1600, 2400]));
  protected readonly credit = computed(() => creditFor(this.current()?.url));

  open(index: number): void {
    this.index.set(index);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected step(delta: number): void {
    const count = this.photos().length;
    this.index.set((this.index() + delta + count) % count);
  }

  protected onKey(event: KeyboardEvent): void {
    if (this.photos().length < 2) return;
    if (event.key === 'ArrowLeft') this.step(-1);
    else if (event.key === 'ArrowRight') this.step(1);
  }

  // Pulsar fuera de la foto (en el fondo del diálogo) también cierra
  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
