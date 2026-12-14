import { ChangeDetectionStrategy, Component, DestroyRef, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { Location, ViewportScroller } from '@angular/common';
import { ActivatedRoute, Router, RouterLink } from '@angular/router';

import { ChatStore } from '../../layout/ai-chat/chat.store';
import { LOGIN_PATH } from '../../core/auth/auth.service';
import { AuthStore } from '../../core/auth/auth.store';
import { CART_LIMITS } from '../../core/cart/cart.models';
import { CartStore } from '../../core/cart/cart.store';
import { PhotoFlight } from '../../core/motion/photo-flight';
import { PageMetaStrategy } from '../../core/services/page-meta.strategy';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { sceneFor } from '../../shared/ui/photo/landscape';
import { MonogramComponent } from '../../shared/ui/monogram/monogram.component';
import { SkeletonComponent } from '../../shared/ui/skeleton/skeleton.component';
import { formatHours, formatRating, plural } from '../../shared/utils/shop-format';
import { StarsComponent } from '../../shared/ui/stars/stars.component';
import { ReviewsSectionComponent } from '../reviews/reviews-section.component';
import { AiInsightsComponent } from './components/ai-insights/ai-insights.component';
import { BookingBarComponent } from './components/booking-bar/booking-bar.component';
import { BookingCardComponent } from './components/booking-card/booking-card.component';
import { GalleryComponent } from './components/gallery/gallery.component';
import { GuideBikeComponent } from './components/guide-bike/guide-bike.component';
import { HostPanelComponent } from './components/host-panel/host-panel.component';
import { ItineraryComponent } from './components/itinerary/itinerary.component';
import { RelatedExperiencesComponent } from './components/related-experiences/related-experiences.component';
import { RouteSignComponent } from './components/route-sign/route-sign.component';
import { ExperienceExtrasStore } from './experience-extras.store';
import { DEPARTURE_PARAM, ExperienceStore } from './experience.store';

/** Los idiomas de las experiencias (los mismos códigos que la API) */
const LANGUAGES: Record<string, string> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  it: 'Italiano',
  pt: 'Portugués',
  ca: 'Catalán',
  eu: 'Euskera',
  gl: 'Gallego',
};

/**
 * El detalle de una experiencia (modo Operate): entender qué carretera es, con quién y cuándo, y
 * elegir una salida. La salida elegida va en la URL (?salida=) y "Añadir al carrito" guarda sus
 * plazas en el carrito (CartStore; sin sesión, lleva a entrar y vuelve aquí).
 * Contrato de dirección: .impeccable/surfaces/moto-routes-web-src-app-features-experience.md
 */
@Component({
  selector: 'app-experience-page',
  imports: [
    RouterLink,
    GalleryComponent,
    RouteSignComponent,
    BookingCardComponent,
    BookingBarComponent,
    ItineraryComponent,
    HostPanelComponent,
    GuideBikeComponent,
    RelatedExperiencesComponent,
    MonogramComponent,
    SkeletonComponent,
    IconComponent,
    AiInsightsComponent,
    StarsComponent,
    ReviewsSectionComponent,
  ],
  providers: [ExperienceStore, ExperienceExtrasStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './experience-page.component.html',
  styleUrl: './experience-page.component.css',
})
export class ExperiencePageComponent {
  /** El paisaje de la galería: el de su tipo de carretera */
  protected readonly sceneOf = sceneFor;
  /** El :slug de la URL */
  readonly slug = input.required<string>();

  protected readonly store = inject(ExperienceStore);
  protected readonly extras = inject(ExperienceExtrasStore);
  protected readonly cart = inject(CartStore);
  private readonly auth = inject(AuthStore);
  private readonly meta = inject(PageMetaStrategy);
  private readonly router = inject(Router);
  private readonly location = inject(Location);
  private readonly scroller = inject(ViewportScroller);
  // Si se llegó desde otra página de la web (el Shop, con sus filtros), atrás vuelve a ella tal cual.
  // Se mira la navegación que está creando esta página: si tiene una anterior, se vino desde dentro
  private readonly cameFromSite = !!this.router.getCurrentNavigation()?.previousNavigation;

  protected readonly experience = this.store.experience;
  /** La portada que ya se veía en la tarjeta, si se ha entrado pulsándola */
  private readonly flight = inject(PhotoFlight).current;
  protected readonly preview = computed(() => (this.flight()?.slug === this.slug() ? (this.flight()?.src ?? null) : null));
  /** Las plazas que se van a añadir de la salida elegida */
  protected readonly quantity = signal(1);
  /** Hasta cuántas: las libres de esa salida y el tope del carrito */
  protected readonly maxQuantity = computed(() => Math.min(this.store.selected()?.seatsLeft ?? 0, CART_LIMITS.quantityMax));
  /** Lo que ha pasado al añadir: añadida (con enlace al carrito), el motivo si falla, o nada */
  protected readonly added = signal<boolean | null>(null);
  protected readonly hours = formatHours;
  protected readonly plural = plural;
  protected readonly rating = formatRating;

  constructor() {
    effect(() => void this.store.load(this.slug()));

    // El asistente (en el armazón) sabe de qué experiencia se habla mientras se ve su ficha
    const chat = inject(ChatStore);
    effect(() => {
      const experience = this.experience();
      chat.setContext(experience ? { slug: experience.slug, title: experience.title } : null);
    });
    inject(DestroyRef).onDestroy(() => chat.setContext(null));

    // Las parecidas y la ficha de la moto, cuando ya se sabe qué experiencia es
    effect(() => {
      const experience = this.experience();
      untracked(() => this.extras.load(experience));
    });

    // Otra salida: una plaza y sin el aviso de la anterior
    effect(() => {
      this.store.selected();
      untracked(() => {
        this.quantity.set(1);
        this.added.set(null);
      });
    });

    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => this.store.setSelectedSlug(params.get(DEPARTURE_PARAM)));

    // El título de la pestaña y la descripción, con el nombre de la experiencia (SEO)
    effect(() => {
      if (this.store.status() === 'notFound') this.meta.set('Experiencia no encontrada');
      const experience = this.experience();
      if (!experience) return;
      const description = experience.description?.slice(0, 155) ?? `Salida guiada en moto con ${experience.host?.name ?? 'Routly'}.`;
      this.meta.set(experience.title, description);
    });
  }

  /** Añade las plazas elegidas al carrito. Sin sesión, a entrar con la vuelta a esta misma página. */
  protected async addToCart(): Promise<void> {
    const departure = this.store.selected();
    if (!departure) return;
    if (!this.auth.isLoggedIn()) {
      void this.router.navigate([LOGIN_PATH], { queryParams: { volver: this.router.url } });
      return;
    }
    this.added.set(await this.cart.add({ departureId: departure._id, quantity: this.quantity() }));
  }

  protected language(code: string): string {
    return LANGUAGES[code] ?? code.toUpperCase();
  }

  /** Baja a una parte de la página. No es un enlace a "#...": con <base href="/"> llevaría al Home. */
  protected goTo(id: string): void {
    this.scroller.scrollToAnchor(id);
  }

  protected back(): void {
    if (this.cameFromSite) this.location.back();
    else void this.router.navigate(['/experiencias']);
  }
}
