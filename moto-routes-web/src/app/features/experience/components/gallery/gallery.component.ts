import { ChangeDetectionStrategy, Component, computed, input, signal } from '@angular/core';

import { ShopImage } from '../../../../core/api/shop.models';
import { creditFor, creditLabel } from '../../../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../../../core/photos/photo-credits';
import { FLIGHT_NAME } from '../../../../core/motion/photo-flight';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { PhotoViewerComponent } from '../../../../shared/ui/photo-viewer/photo-viewer.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { SkeletonComponent } from '../../../../shared/ui/skeleton/skeleton.component';
import { SceneKind } from '../../../../shared/ui/photo/landscape';

/**
 * La galería del detalle. En escritorio, un mosaico: la portada en grande y, al lado, dos o cuatro
 * más; en el móvil, todas en fila, con scroll-snap y sus puntos. Cada foto se abre en el visor a
 * pantalla completa, con su crédito. Sin fotos, una sola imagen: el paisaje de la marca.
 *
 * La portada es la que recibe la foto de la tarjeta al entrar (core/motion/photo-flight.ts).
 */
@Component({
  selector: 'app-gallery',
  imports: [IconComponent, PhotoComponent, PhotoViewerComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './gallery.component.html',
  styleUrl: './gallery.component.css',
})
export class GalleryComponent {
  readonly images = input.required<ShopImage[]>();
  readonly title = input.required<string>();
  readonly seed = input.required<string>();
  /** El paisaje del tipo de carretera, para las fotos que no cargan */
  readonly scene = input<SceneKind | null>(null);

  /** Los datos aún no han llegado: el mosaico con sus huecos. */
  readonly loading = input(false);
  /** La portada que ya se tenía en la tarjeta: se ve hasta que llega la del detalle. */
  readonly preview = input<string | null>(null);
  protected readonly flightName = FLIGHT_NAME;

  protected readonly photos = computed(() =>
    this.images().map((image) => {
      const credit = creditFor(image.url, PHOTO_CREDITS);
      return { _id: image._id, url: image.url, alt: image.alt || this.title(), credit: credit && creditLabel(credit) };
    }),
  );

  /** Cuántas caben en el mosaico: la grande y dos o cuatro más (o las que haya, si son menos) */
  protected readonly tiles = computed(() => {
    const count = this.images().length;
    return count >= 5 ? 5 : Math.min(count, 3);
  });

  /** La foto que se ve en la fila del móvil */
  protected readonly current = signal(0);

  protected onScroll(track: HTMLElement): void {
    this.current.set(Math.round(track.scrollLeft / Math.max(1, track.clientWidth)));
  }
}
