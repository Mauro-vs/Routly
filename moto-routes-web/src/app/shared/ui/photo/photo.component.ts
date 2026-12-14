import { ChangeDetectionStrategy, Component, computed, effect, input, signal } from '@angular/core';

import { PhotoCreditLabel } from '../../../core/photos/photo-credit';
import { SceneKind, drawScene } from './landscape';

/**
 * Una foto que ocupa su caja (object-fit: cover) con su tamaño reservado: quien la usa le da la
 * proporción con `aspect-ratio`, así no hay saltos mientras carga.
 *
 * Debajo siempre está un paisaje de la marca (landscape.ts: montaña, costa, puertos, viñedos o uno
 * general, con la luz del día que toque), y la foto aparece encima cuando llega.
 * Así, sin url, si la foto falla o si el servidor de imágenes no contesta nunca (pasa con picsum),
 * se ve el paisaje y no un hueco ni un icono roto.
 *
 * Las fotos del seed salen de una CDN que da cualquier ancho (images.unsplash.com con imgix y
 * Special:FilePath de Wikimedia Commons): con ellas hay srcset (los anchos de `widths`) y el navegador
 * elige según `sizes`. Con cualquier otra URL, la foto tal cual, sin srcset. La proporción que se
 * declara es 3:2 (1200 × 800), la de las fotos del seed; la caja la pone quien la usa.
 *
 * Donde se pide (el hero y la galería), el crédito de la foto va en una pastilla abajo a la derecha.
 */
@Component({
  selector: 'ui-photo',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './photo.component.html',
  styleUrl: './photo.component.css',
})
export class PhotoComponent {
  readonly src = input<string | null>(null);
  /** Texto alternativo. Vacío si la foto es decorativa (el texto de al lado ya la nombra). */
  readonly alt = input('');
  /** De qué se dibuja el paisaje de recurso: el slug de lo que enseña. */
  readonly seed = input('routly');
  /** Qué paisaje se dibuja: el del tipo de carretera (sceneFor). Sin él, uno según la semilla. */
  readonly scene = input<SceneKind | null>(null);
  /** La primera imagen de la página (la del Home): se pide enseguida, no al llegar a ella. */
  readonly priority = input(false);
  /** Los anchos del srcset, en píxeles. */
  readonly widths = input<readonly number[]>(DEFAULT_WIDTHS);
  /** Qué ancho ocupa la foto en la página, para que el navegador elija del srcset. */
  readonly sizes = input('100vw');
  /** La misma foto a otro tamaño, ya descargada: se ve hasta que llega la buena, en vez del paisaje. */
  readonly preview = input<string | null>(null);
  /** El crédito de la foto ("Foto: Autor · Unsplash" y su enlace), solo donde se enseña. */
  readonly credit = input<PhotoCreditLabel | null>(null);

  protected readonly failed = signal(false);
  protected readonly loaded = signal(false);
  protected readonly showsImage = computed(() => !!this.src() && !this.failed());
  protected readonly srcset = computed(() => srcsetFor(this.src(), this.widths()));
  protected readonly landscape = computed(() => drawScene(this.seed(), this.scene()));
  protected readonly gradientId = `sky-${nextId++}`;

  constructor() {
    // Otra url, otra oportunidad de cargar
    effect(() => {
      this.src();
      this.failed.set(false);
      this.loaded.set(false);
    });
  }
}

let nextId = 0;

const DEFAULT_WIDTHS: readonly number[] = [400, 640, 1024, 1600, 2400];

/** El parámetro del ancho en cada CDN que sabe dar la foto a otro tamaño. */
function widthParam(url: URL): string | null {
  if (url.hostname === 'images.unsplash.com') return 'w';
  if (url.hostname === 'commons.wikimedia.org' && url.pathname.startsWith('/wiki/Special:FilePath/')) return 'width';
  return null;
}

/**
 * Wikimedia Commons solo tiene miniaturas de estos anchos: otro lo redondea hacia arriba (pedir 640 da
 * 960). Por encima de 1920 sirve el original, que pesa varios MB y a menudo responde 429.
 */
const WIKIMEDIA_WIDTHS = [500, 960, 1280, 1920] as const;

/** Cada ancho, al de la miniatura que de verdad llega (sin repetir). */
function wikimediaWidths(widths: readonly number[]): number[] {
  return [...new Set(widths.map((width) => WIKIMEDIA_WIDTHS.find((step) => step >= width) ?? 1920))];
}

/** El srcset de la foto a cada ancho, o null si la URL no es de una CDN que cambie el tamaño. */
export function srcsetFor(src: string | null, widths: readonly number[]): string | null {
  if (!src || widths.length === 0) return null;
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return null;
  }
  const param = widthParam(url);
  if (!param) return null;
  return (param === 'width' ? wikimediaWidths(widths) : [...widths])
    .map((width) => {
      url.searchParams.set(param, String(width));
      return `${url.href} ${width}w`;
    })
    .join(', ');
}
