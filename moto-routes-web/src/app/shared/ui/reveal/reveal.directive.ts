import { DestroyRef, Directive, ElementRef, afterNextRender, inject, input } from '@angular/core';

/** Lo que tarda cada pieza y lo que se llevan entre ellas, en ms. */
const DURATION = 420;
const STAGGER = 60;
/** A partir de la octava entran juntas: nadie espera a una cola. */
const MAX_STEPS = 8;

/**
 * Las piezas de una lista entran una detrás de otra la primera vez que se llega a ella. Lo que ya se
 * ve al cargar no se toca, y con movimiento reducido no hay nada que hacer: todo está en su sitio.
 *
 *   <ul appReveal>…</ul>                  sus hijos
 *   <ui-carousel appReveal="[role=list] > *">
 */
@Directive({ selector: '[appReveal]' })
export class RevealDirective {
  /** Qué piezas, si no son sus hijos directos. */
  readonly pieces = input('', { alias: 'appReveal' });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);

    afterNextRender(() => {
      if (typeof IntersectionObserver === 'undefined' || matchMedia('(prefers-reduced-motion: reduce)').matches) return;
      if (host.getBoundingClientRect().top < innerHeight) return;

      host.style.opacity = '0';
      const observer = new IntersectionObserver(
        ([entry]) => {
          if (!entry?.isIntersecting) return;
          observer.disconnect();
          host.style.opacity = '';
          const selector = this.pieces();
          const items = selector ? host.querySelectorAll(selector) : host.children;
          Array.from(items).forEach((item, index) =>
            item.animate([{ opacity: 0, transform: 'translateY(18px)' }, { opacity: 1, transform: 'none' }], {
              duration: DURATION,
              delay: Math.min(index, MAX_STEPS) * STAGGER,
              easing: 'cubic-bezier(0.23, 1, 0.32, 1)',
              fill: 'backwards',
            }),
          );
        },
        { rootMargin: '0px 0px -8% 0px' },
      );
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
