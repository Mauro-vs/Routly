import { DestroyRef, Injectable, computed, inject, signal } from '@angular/core';

import { toApiError } from '../../core/api/api-error';
import { ApiService, SHOP_URL } from '../../core/api/api.service';
import { ShopCategory, ShopDeparture, ShopExperience, ShopHost, ShopLocation, ShopPage } from '../../core/api/shop.models';
import { Review, ReviewsPage } from '../reviews/reviews.models';

export type HomeStatus = 'loading' | 'ready' | 'error';

/** Las cifras del Home. partial: hay más experiencias de las cargadas, y los totales son "más de" */
export interface HomeStats {
  experiences: number;
  destinations: number;
  km: number;
  /** La media de todas las opiniones, o null si aún no hay (o no se han cargado todas) */
  rating: number | null;
  partial: boolean;
}

/** Una opinión del Home, con la experiencia de la que habla */
export interface HomeReview {
  review: Review;
  experience: ShopExperience;
}

/** Cuántas tarjetas trae cada carrusel (el máximo de la API es 50) */
const RAIL_LIMIT = 12;
/** Cuántas filas trae el tablón de próximas salidas */
const BOARD_LIMIT = 5;
/** Las experiencias de las que salen las cifras y las destacadas (el máximo de la API) */
const EXPERIENCES_LIMIT = 50;
/** Cuántas opiniones se enseñan, cada una de una experiencia */
const REVIEWS_LIMIT = 3;
/** De cada experiencia se miran unas cuantas, por si la primera no tiene comentario */
const REVIEWS_PER_EXPERIENCE = 10;

/**
 * El estado del Home: los tres carruseles (tipos de carretera, anfitriones y destinos), las
 * experiencias (de ellas salen las cifras y las destacadas) y las próximas salidas, pedidos a la vez.
 * Después, sin hacer esperar a la página, lo que la completa: las plazas que quedan en cada salida
 * del tablón y las mejores opiniones. Si eso falla, la página se queda sin ello y no avisa.
 * Vive con la página (se provee en ella): al salir, lo que estuviera pidiendo se cancela.
 */
@Injectable()
export class HomeStore {
  private readonly api = inject(ApiService);
  /** El de la última carga: al pedir otra (o salir de la página) se aborta */
  private controller: AbortController | null = null;

  readonly status = signal<HomeStatus>('loading');
  readonly error = signal<string | null>(null);
  readonly categories = signal<ShopCategory[]>([]);
  readonly hosts = signal<ShopHost[]>([]);
  readonly locations = signal<ShopLocation[]>([]);
  readonly total = signal<number | null>(null);
  /** Las que salen antes, de la más próxima a la más lejana, para el tablón */
  readonly upcoming = signal<ShopExperience[]>([]);
  readonly experiences = signal<ShopExperience[]>([]);
  /** Las plazas que quedan en la próxima salida de cada experiencia del tablón, por su slug */
  readonly seatsLeft = signal<Record<string, number>>({});
  readonly reviews = signal<HomeReview[]>([]);

  readonly stats = computed<HomeStats>(() => {
    const list = this.experiences();
    const total = this.total() ?? 0;
    const partial = total > list.length;
    // Varias experiencias comparten ruta: cada una cuenta una vez
    const routes = new Map(list.flatMap(({ route }) => (route ? [[route._id, route]] : [])));
    const places = new Set([...routes.values()].flatMap((route) => [route.startLocation?._id, route.endLocation?._id]));
    places.delete(undefined);
    const votes = list.reduce((sum, { rating }) => sum + (rating?.count ?? 0), 0);
    const points = list.reduce((sum, { rating }) => sum + (rating ? rating.average * rating.count : 0), 0);
    return {
      experiences: total,
      destinations: places.size,
      km: [...routes.values()].reduce((sum, route) => sum + route.distance, 0),
      rating: votes > 0 && !partial ? points / votes : null,
      partial,
    };
  });

  /**
   * Las destacadas: las que se pueden reservar, de más a menos nota. Son cinco, tres o una, que es
   * como se compone su mosaico.
   */
  readonly featured = computed(() => {
    const list = this.experiences()
      .filter((experience) => experience.nextDepartureAt !== null)
      .sort((a, b) => score(b) - score(a));
    return list.slice(0, list.length >= 5 ? 5 : list.length >= 3 ? 3 : 1);
  });

  /** La foto de portada: la del tipo de carretera con más experiencias (o el paisaje de marca). */
  readonly cover = computed(() => {
    const [top] = [...this.categories()].sort((a, b) => b.experienceCount - a.experienceCount);
    return top ? { url: top.coverImage?.url ?? null, seed: top.slug } : null;
  });

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  async load(): Promise<void> {
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this.status.set('loading');
    this.error.set(null);

    try {
      const [categories, hosts, locations, experiences, upcoming] = await Promise.all([
        this.api.get<{ data: ShopCategory[] }>(`${SHOP_URL}/categories`, { limit: RAIL_LIMIT }, { signal: controller.signal }),
        this.api.get<{ data: ShopHost[] }>(`${SHOP_URL}/hosts`, { limit: RAIL_LIMIT }, { signal: controller.signal }),
        this.api.get<{ data: ShopLocation[] }>(`${SHOP_URL}/locations`, { limit: RAIL_LIMIT }, { signal: controller.signal }),
        this.api.get<ShopPage<ShopExperience>>(`${SHOP_URL}/experiences`, { limit: EXPERIENCES_LIMIT }, { signal: controller.signal }),
        this.api.get<ShopPage<ShopExperience>>(`${SHOP_URL}/experiences`, {
          hasDepartures: true,
          sort: 'nextDepartureAt',
          limit: BOARD_LIMIT,
        }, { signal: controller.signal }),
      ]);
      if (controller.signal.aborted) return;
      this.categories.set(categories.data);
      this.hosts.set(hosts.data);
      this.locations.set(locations.data);
      this.experiences.set(experiences.data);
      this.total.set(experiences.pagination.total);
      this.upcoming.set(upcoming.data);
      this.status.set('ready');
      void this.loadSeats(controller.signal);
      void this.loadReviews(controller.signal);
    } catch (error) {
      // Ya hay otra carga en camino
      if (controller.signal.aborted) return;
      this.error.set(toApiError(error).message);
      this.status.set('error');
    }
  }

  private async loadSeats(signal: AbortSignal): Promise<void> {
    const entries = await settled(
      this.upcoming().map(async ({ slug, nextDepartureAt }) => {
        const { data } = await this.api.get<{ data: ShopDeparture[] }>(`${SHOP_URL}/experiences/${slug}/departures`, {}, { signal });
        const next = data.find((departure) => departure.startAt === nextDepartureAt);
        return next ? ([slug, next.seatsLeft] as const) : null;
      }),
    );
    if (!signal.aborted) this.seatsLeft.set(Object.fromEntries(entries));
  }

  /** La mejor opinión (si puede ser, con algo escrito) de cada una de las experiencias con más nota */
  private async loadReviews(signal: AbortSignal): Promise<void> {
    const best = this.experiences()
      .filter((experience) => (experience.rating?.count ?? 0) > 0)
      .sort((a, b) => score(b) - score(a))
      .slice(0, REVIEWS_LIMIT);
    const reviews = await settled(
      best.map(async (experience) => {
        const { data } = await this.api.get<ReviewsPage>(`${SHOP_URL}/experiences/${experience.slug}/reviews`, { sort: 'best', limit: REVIEWS_PER_EXPERIENCE }, { signal });
        const review = data.find(({ comment }) => comment) ?? data[0];
        return review ? { review, experience } : null;
      }),
    );
    if (!signal.aborted) this.reviews.set(reviews);
  }
}

const score = (experience: ShopExperience): number => experience.rating?.average ?? 0;

/** Lo que ha llegado bien, en su orden: lo que falla o viene vacío se queda fuera. */
async function settled<T>(tasks: Promise<T | null>[]): Promise<T[]> {
  const results = await Promise.allSettled(tasks);
  return results.flatMap((result) => (result.status === 'fulfilled' && result.value !== null ? [result.value] : []));
}
