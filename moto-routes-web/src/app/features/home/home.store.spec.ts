import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { HomeStore } from './home.store';
import { review } from '../reviews/testing/reviews.fixtures';
import { HOME_CATEGORIES, HOME_HOSTS, HOME_LOCATIONS, flushHome, homeExperience, rating } from './testing/home.fixtures';

describe('HomeStore', () => {
  let store: HomeStore;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting(), HomeStore],
    });
    store = TestBed.inject(HomeStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('pide los tres carruseles y el total a la vez, y queda listo', async () => {
    const done = store.load();
    expect(store.status()).toBe('loading');

    flushHome(http);
    await done;

    expect(store.status()).toBe('ready');
    expect(store.categories()).toEqual(HOME_CATEGORIES);
    expect(store.hosts()).toEqual(HOME_HOSTS);
    expect(store.locations()).toEqual(HOME_LOCATIONS);
    expect(store.total()).toBe(12);
  });

  it('la foto de portada es la del tipo de carretera con más experiencias', async () => {
    const done = store.load();
    flushHome(http);
    await done;

    expect(store.cover()).toEqual({ url: 'https://example.com/montana.jpg', seed: 'montana-1' });
  });

  it('si algo falla, queda en error con su mensaje, y reintentar vuelve a pedirlo todo', async () => {
    const failed = store.load();
    http.expectOne((req) => req.url === '/api/shop/categories').flush(null, { status: 500, statusText: 'Error' });
    http.match(() => true).forEach((request) => request.flush({ data: [], pagination: { total: 0, page: 1, limit: 1, totalPages: 0 } }));
    await failed;

    expect(store.status()).toBe('error');
    expect(store.error()).toContain('Algo ha fallado');

    const retried = store.load();
    flushHome(http);
    await retried;
    expect(store.status()).toBe('ready');
  });

  const tick = () => new Promise((resolve) => setTimeout(resolve));

  async function loadWith(experiences: ReturnType<typeof homeExperience>[], total = experiences.length): Promise<void> {
    const done = store.load();
    flushHome(http, { experiences, total });
    await done;
  }

  it('las cifras: cada ruta y cada destino cuentan una vez, y la nota pesa por sus opiniones', async () => {
    const a = homeExperience('a', { rating: rating(5, 1) });
    const b = homeExperience('b', { rating: rating(4, 3), route: { ...a.route!, _id: 'r-b', distance: 50 } });
    const c = homeExperience('c', { route: a.route, rating: rating(0, 0) });
    await loadWith([a, b, c]);
    http.match(() => true);

    expect(store.stats()).toEqual({ experiences: 3, destinations: 2, km: 150, rating: 4.25, partial: false });
  });

  it('con más experiencias de las que caben, las cifras son parciales y la nota no se da', async () => {
    await loadWith([homeExperience('a', { rating: rating(5, 1) })], 80);
    http.match(() => true);

    expect(store.stats()).toEqual(jasmine.objectContaining({ experiences: 80, rating: null, partial: true }));
  });

  it('las destacadas: las reservables de más nota, y cinco, tres o una', async () => {
    const list = [1, 2, 3, 4, 5, 6].map((n) => homeExperience(String(n), { rating: rating(n / 2 + 1, 1) }));
    await loadWith([...list, homeExperience('sin-fecha', { rating: rating(5, 9), nextDepartureAt: null })]);
    http.match(() => true);
    expect(store.featured().map((experience) => experience._id)).toEqual(['6', '5', '4', '3', '2']);

    await loadWith(list.slice(0, 4));
    http.match(() => true);
    expect(store.featured().length).toBe(3);

    await loadWith(list.slice(0, 2));
    http.match(() => true);
    expect(store.featured().length).toBe(1);
  });

  it('después pide las plazas del tablón y las mejores opiniones; lo que falla se queda fuera', async () => {
    const a = homeExperience('a', { rating: rating(5, 2) });
    const b = homeExperience('b', { rating: rating(4, 2) });
    const done = store.load();
    flushHome(http, { experiences: [b, a], total: 2, upcoming: [a, b] });
    await done;
    expect(store.status()).toBe('ready');

    http.expectOne('/api/shop/experiences/experiencia-a/departures').flush({ data: [{ startAt: a.nextDepartureAt, seatsLeft: 2 }] });
    http.expectOne('/api/shop/experiences/experiencia-b/departures').flush(null, { status: 500, statusText: 'Error' });
    http
      .expectOne((req) => req.url === '/api/shop/experiences/experiencia-a/reviews' && req.params.get('sort') === 'best')
      .flush({ data: [review('r0', { comment: null }), review('r1')] });
    http.expectOne((req) => req.url === '/api/shop/experiences/experiencia-b/reviews').flush({ data: [] });
    await tick();

    expect(store.seatsLeft()).toEqual({ 'experiencia-a': 2 });
    expect(store.reviews().map((item) => [item.review._id, item.experience._id])).toEqual([['r1', 'a']]);
    expect(store.status()).toBe('ready');
  });

  it('al destruirse cancela lo que estaba pidiendo, sin quedar en error', async () => {
    const done = store.load();
    const requests = http.match(() => true);

    TestBed.resetTestingModule();
    await done;

    expect(requests.every((request) => request.cancelled)).toBeTrue();
    expect(store.status()).toBe('loading');
  });
});
