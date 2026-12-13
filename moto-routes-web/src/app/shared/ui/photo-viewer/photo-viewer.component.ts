import { ChangeDetectionStrategy, Component, ElementRef, computed, input, signal, viewChild } from '@angular/core';

import { PhotoCreditLabel } from '../../../core/photos/photo-credit';
import { IconComponent } from '../icon/icon.component';
import { srcsetFor } from '../photo/photo.component';

export interface ViewerPhoto {
  _id: string;
  url: string;
  width?: number | null;
  height?: number | null;
  /** Qué se ve; sin él, es la foto de un cliente */
  alt?: string | null;
  /** De quién es, si se sabe */
  author?: string;
  /** El crédito, en las que lo llevan */
  credit?: PhotoCreditLabel | null;
}

/** Los anchos a los que se pide la foto grande, en las CDN que los dan */
const WIDTHS = [1024, 1600, 2400];

/**
 * El visor de fotos a pantalla completa: un <dialog> modal (el foco queda dentro y Esc lo cierra,
 * como cualquier diálogo del navegador; al cerrar, el foco vuelve a donde estaba), con anterior y
 * siguiente en botones y con las flechas, el contador y el crédito de cada foto.
 */
@Component({
  selector: 'ui-photo-viewer',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './photo-viewer.component.html',
  styleUrl: './photo-viewer.component.css',
})
export class PhotoViewerComponent {
  readonly photos = input.required<ViewerPhoto[]>();
  /** El nombre del diálogo */
  readonly label = input('Fotos de los clientes');

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly index = signal(-1);
  protected readonly current = computed(() => this.photos()[this.index()] ?? null);
  protected readonly srcset = computed(() => srcsetFor(this.current()?.url ?? null, WIDTHS));

  open(index: number): void {
    this.index.set(index);
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
  }

  close(): void {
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
