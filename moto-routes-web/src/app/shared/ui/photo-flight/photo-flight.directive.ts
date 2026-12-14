import { Directive, ElementRef, OnInit, inject, input } from '@angular/core';

import { FLIGHT_ATTRIBUTE, FLIGHT_NAME, PhotoFlight, clearFlightNames } from '../../../core/motion/photo-flight';

/**
 * En el enlace de una tarjeta de experiencia: al pulsarlo, su foto vuela a la del detalle; al volver
 * atrás, si la tarjeta ya está en la página, la foto vuelve a ella.
 *
 *   <a [routerLink]="['/experiencias', slug]" [appPhotoFlight]="slug"><ui-photo … /></a>
 */
@Directive({
  selector: '[appPhotoFlight]',
  host: { '(click)': 'takeOff()' },
})
export class PhotoFlightDirective implements OnInit {
  /** El slug de la experiencia. */
  readonly slug = input.required<string>({ alias: 'appPhotoFlight' });

  private readonly host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
  private readonly flight = inject(PhotoFlight);

  ngOnInit(): void {
    // La foto está dentro y aún no se ha creado: se espera a que la haya
    if (this.flight.current()?.slug === this.slug()) queueMicrotask(() => this.name());
  }

  protected takeOff(): void {
    const image = this.host.querySelector('img');
    const src = image?.currentSrc || image?.src;
    this.flight.start(src ? { slug: this.slug(), src } : null);
    this.name();
  }

  private name(): void {
    const photo = this.host.querySelector<HTMLElement>('ui-photo');
    if (!photo) return;
    clearFlightNames();
    photo.setAttribute(FLIGHT_ATTRIBUTE, '');
    photo.style.viewTransitionName = FLIGHT_NAME;
  }
}
