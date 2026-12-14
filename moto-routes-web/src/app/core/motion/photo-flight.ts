import { Injectable, signal } from '@angular/core';
import { ViewTransitionInfo } from '@angular/router';

/** El nombre que comparten la foto de la tarjeta y la del detalle: el navegador une las dos. */
export const FLIGHT_NAME = 'experience-photo';

/** Marca los elementos que llevan (o han llevado) el nombre, para quitárselo. */
export const FLIGHT_ATTRIBUTE = 'data-photo-flight';

export interface Flight {
  slug: string;
  /** La foto tal como ya está en la tarjeta: descargada, se pinta al momento en el detalle. */
  src: string;
}

/**
 * La foto que va de la tarjeta al detalle de una experiencia (y vuelve). La tarjeta la apunta al
 * pulsarla; el detalle la enseña enseguida, mientras llegan sus datos, y así la transición tiene
 * adónde ir.
 */
@Injectable({ providedIn: 'root' })
export class PhotoFlight {
  private readonly _current = signal<Flight | null>(null);
  readonly current = this._current.asReadonly();

  start(flight: Flight | null): void {
    this._current.set(flight);
  }
}

/** Solo un elemento de la página puede llevar el nombre: con dos, el navegador no anima nada. */
export function clearFlightNames(root: ParentNode = document): void {
  for (const element of Array.from(root.querySelectorAll<HTMLElement>(`[${FLIGHT_ATTRIBUTE}]`))) {
    element.style.viewTransitionName = 'none';
  }
}

const reducedMotion = (): boolean => matchMedia('(prefers-reduced-motion: reduce)').matches;

/** La página de una navegación, sin parámetros ni fragmento. */
function pageOf(snapshot: ViewTransitionInfo['to']): string {
  const parts: string[] = [];
  for (let part: typeof snapshot | null = snapshot; part; part = part.firstChild) {
    parts.push(...part.url.map((segment) => segment.path));
  }
  return parts.join('/');
}

/**
 * Cada cambio de página lleva su transición, salvo con movimiento reducido o si solo cambian los
 * filtros o la salida elegida (la misma página con otros parámetros). Al terminar, se quita el nombre
 * de la foto: en la siguiente navegación ya no tiene que volar.
 */
export function onViewTransition({ transition, from, to }: ViewTransitionInfo): void {
  if (reducedMotion() || pageOf(from) === pageOf(to)) transition.skipTransition();
  // Una transición que se salta rechaza sus promesas: no es un fallo
  transition.ready.catch(() => undefined);
  void transition.finished.catch(() => undefined).then(() => clearFlightNames());
}
