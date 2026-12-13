import { ViewportScroller } from '@angular/common';
import { ChangeDetectionStrategy, Component, Injector, afterNextRender, computed, inject } from '@angular/core';
import { ActivatedRoute, Params, Router } from '@angular/router';

import { creditLabel, photoById } from '../../core/photos/photo-credit';
import { HOME_HERO_ID, PHOTO_CREDITS } from '../../core/photos/photo-credits';
import { PhotoComponent } from '../../shared/ui/photo/photo.component';
import { SceneKind, sceneFor } from '../../shared/ui/photo/landscape';
import { formatNumber } from '../../shared/utils/shop-format';
import { ClosingBannerComponent } from './components/closing-banner/closing-banner.component';
import { DeparturesBoardComponent } from './components/departures-board/departures-board.component';
import { FeaturedExperiencesComponent } from './components/featured-experiences/featured-experiences.component';
import { HomeStatsComponent } from './components/home-stats/home-stats.component';
import { HostCardComponent } from './components/host-card/host-card.component';
import { HowItWorksComponent } from './components/how-it-works/how-it-works.component';
import { PlaceCardComponent } from './components/place-card/place-card.component';
import { PlaceRailComponent } from './components/place-rail/place-rail.component';
import { RiderReviewsComponent } from './components/rider-reviews/rider-reviews.component';
import { SignPanelComponent } from './components/sign-panel/sign-panel.component';
import { HomeStore } from './home.store';

/** Lo que pinta la tarjeta de un destino o de un tipo de carretera */
interface PlaceItem {
  id: string;
  name: string;
  text?: string | null;
  count: number;
  photo: string | null;
  seed: string;
  /** El paisaje si no hay foto; sin él, uno según la semilla */
  scene?: SceneKind | null;
  queryParams: Params;
}

/**
 * El Home (modo Persuade): la carretera de Sa Calobra a sangre y, encima, el panel de orientación
 * con los tipos de carretera y la búsqueda. Debajo, las cifras, el tablón de salidas, las
 * destacadas, los destinos, cómo funciona, los tipos de carretera, las opiniones y los guías. Todo
 * lleva al Shop con el filtro puesto en la URL, o al detalle.
 * Contrato de dirección: .impeccable/surfaces/moto-routes-web-src-app-features-home.md
 */
@Component({
  selector: 'app-home-page',
  imports: [
    ClosingBannerComponent,
    DeparturesBoardComponent,
    FeaturedExperiencesComponent,
    HomeStatsComponent,
    HostCardComponent,
    HowItWorksComponent,
    PhotoComponent,
    PlaceCardComponent,
    PlaceRailComponent,
    RiderReviewsComponent,
    SignPanelComponent,
  ],
  providers: [HomeStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './home-page.component.html',
  styleUrl: './home-page.component.css',
})
export class HomePageComponent {
  protected readonly store = inject(HomeStore);
  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly scroller = inject(ViewportScroller);
  private readonly injector = inject(Injector);

  protected readonly hero = photoById(HOME_HERO_ID, PHOTO_CREDITS);
  protected readonly heroCredit = creditLabel(this.hero);

  /** El total del hito, con su separador de miles en español */
  protected readonly totalLabel = computed(() => formatNumber(this.store.total() ?? 0));

  protected readonly categories = computed<PlaceItem[]>(() =>
    this.store.categories().map((category) => ({
      id: category._id,
      name: category.name,
      text: category.description,
      count: category.experienceCount,
      photo: category.coverImage?.url ?? null,
      seed: category.slug,
      scene: sceneFor(category.name),
      queryParams: { categoria: category.slug },
    })),
  );

  protected readonly locations = computed<PlaceItem[]>(() =>
    this.store.locations().map((location) => ({
      id: location._id,
      name: location.city,
      count: location.experienceCount,
      photo: location.coverImage?.url ?? null,
      seed: location.slug,
      queryParams: { ubicacion: location.slug },
    })),
  );

  constructor() {
    void this.store.load().then(() => this.goToSection());
  }

  /**
   * Al llegar con /#destinos desde otra página, la sección aún no existe cuando el router la busca:
   * se va a ella en cuanto está pintada.
   */
  private goToSection(): void {
    const { fragment } = this.route.snapshot;
    if (!fragment || this.store.status() !== 'ready') return;
    afterNextRender(() => this.scroller.scrollToAnchor(fragment), { injector: this.injector });
  }

  protected search(text: string): void {
    void this.router.navigate(['/experiencias'], { queryParams: text ? { buscar: text } : {} });
  }
}
