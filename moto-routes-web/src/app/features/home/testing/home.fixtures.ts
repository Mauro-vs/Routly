import { HttpTestingController } from '@angular/common/http/testing';

import { Rating, ShopCategory, ShopExperience, ShopHost, ShopLocation } from '../../../core/api/shop.models';

/** Datos de ejemplo del Home para los specs, con la forma de /api/shop. */

export const HOME_CATEGORIES: ShopCategory[] = [
  { _id: 'c1', slug: 'montana-1', name: 'Montaña', experienceCount: 6, coverImage: { _id: 'i1', url: 'https://example.com/montana.jpg', alt: 'Montaña' } },
  { _id: 'c2', slug: 'costa-2', name: 'Costa', experienceCount: 3, coverImage: null },
];

export const HOME_HOSTS: ShopHost[] = [
  { _id: 'h1', slug: 'pablo-ortega-1', name: 'Pablo Ortega', experienceCount: 5, coverImage: null, biography: 'Guía en el Pirineo.' },
];

export const HOME_LOCATIONS: ShopLocation[] = [
  { _id: 'l1', slug: 'jaca-1', city: 'Jaca', region: 'Aragón', country: 'España', experienceCount: 2, coverImage: null },
];

/** Una experiencia con su ruta (la suya, si no se le da otra) y, si se le da, su nota. */
export function homeExperience(id: string, overrides: Partial<ShopExperience> = {}): ShopExperience {
  const place = (city: string) => ({ _id: `l-${city}`, slug: city.toLowerCase(), city, country: 'España' });
  return {
    _id: id,
    title: `Experiencia ${id}`,
    slug: `experiencia-${id}`,
    language: 'es',
    duration: 5,
    minParticipants: 2,
    maxParticipants: 8,
    host: { _id: 'h1', name: 'Pablo Ortega', slug: 'pablo-ortega-1' },
    route: {
      _id: `r-${id}`,
      title: 'Ruta',
      slug: `ruta-${id}`,
      distance: 100,
      duration: 3,
      difficulty: 'medium',
      category: { _id: 'c1', name: 'Montaña', slug: 'montana-1' },
      startLocation: place('Huesca'),
      endLocation: place('Lleida'),
    },
    guideBike: null,
    coverImage: null,
    priceFrom: 89,
    nextDepartureAt: '2026-12-20T06:00:00.000Z',
    ...overrides,
  };
}

export const rating = (average: number, count: number): Rating => ({ average, count, distribution: {} });

/** Responde las cinco peticiones del Home (o las que se le den). */
export function flushHome(
  http: HttpTestingController,
  {
    categories = HOME_CATEGORIES,
    hosts = HOME_HOSTS,
    locations = HOME_LOCATIONS,
    total = 12,
    upcoming = [] as ShopExperience[],
    experiences = [] as ShopExperience[],
  } = {},
): void {
  http.expectOne((req) => req.url === '/api/shop/categories').flush({ data: categories });
  http.expectOne((req) => req.url === '/api/shop/hosts').flush({ data: hosts });
  http.expectOne((req) => req.url === '/api/shop/locations').flush({ data: locations });
  // Las experiencias con su total y el tablón de próximas salidas
  http
    .expectOne((req) => req.url === '/api/shop/experiences' && !req.params.has('hasDepartures'))
    .flush({ data: experiences, pagination: { total, page: 1, limit: 50, totalPages: 1 } });
  http
    .expectOne((req) => req.url === '/api/shop/experiences' && req.params.has('hasDepartures'))
    .flush({ data: upcoming, pagination: { total: upcoming.length, page: 1, limit: 5, totalPages: 1 } });
}
