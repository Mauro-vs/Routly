import { ChangeDetectionStrategy, Component, DestroyRef, ElementRef, afterNextRender, computed, inject, input, signal, viewChild } from '@angular/core';
import { RouterLink, RouterLinkActive } from '@angular/router';

import { AuthStore } from '../../core/auth/auth.store';
import { CartStore } from '../../core/cart/cart.store';
import { ThemeService } from '../../core/services/theme.service';
import { BrandMarkComponent } from '../../shared/ui/brand-mark/brand-mark.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { MonogramComponent } from '../../shared/ui/monogram/monogram.component';
import { MobileMenuComponent } from './mobile-menu/mobile-menu.component';

/**
 * La cabecera, siempre a la vista: logo, Experiencias, Destinos y Guías (las dos, secciones del
 * Home), el carrito (con sesión, con sus plazas), la cuenta (Entrar o el monograma del cliente) y el
 * tema. En el móvil, los enlaces van en el menú.
 *
 * En el Home empieza transparente sobre la foto (`overlay`) y, al bajar 24 px, toma el fondo de la
 * banda. Lo avisa un IntersectionObserver sobre un centinela de 24 px en lo alto de la página: no
 * hay que escuchar el scroll.
 */
@Component({
  selector: 'app-site-header',
  imports: [RouterLink, RouterLinkActive, BrandMarkComponent, IconComponent, MonogramComponent, MobileMenuComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-header.component.html',
  styleUrl: './site-header.component.css',
  host: { '[class.is-overlay]': 'overlay()', '[class.is-scrolled]': 'scrolled()' },
})
export class SiteHeaderComponent {
  /** Transparente, sobre la foto del Home */
  readonly overlay = input(false);

  protected readonly theme = inject(ThemeService);
  protected readonly auth = inject(AuthStore);
  protected readonly cart = inject(CartStore);
  protected readonly scrolled = signal(false);
  protected readonly cartLabel = computed(() => {
    const seats = this.cart.totalItems();
    return seats === 0 ? 'Carrito, vacío' : `Carrito, ${seats} ${seats === 1 ? 'plaza' : 'plazas'}`;
  });
  protected readonly themeLabel = computed(() =>
    this.theme.theme() === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro',
  );
  private readonly sentinel = viewChild.required<ElementRef<HTMLElement>>('sentinel');

  constructor() {
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new IntersectionObserver(([entry]) => this.scrolled.set(!entry?.isIntersecting));
      observer.observe(this.sentinel().nativeElement);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }
}
