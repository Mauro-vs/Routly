import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { experience } from '../shop/testing/shop.fixtures';
import { ExperienceExtrasStore } from './experience-extras.store';
import { DETAIL } from './testing/experience.fixtures';

describe('ExperienceExtrasStore', () => {
  let store: ExperienceExtrasStore;
  let http: HttpTestingController;
  const tick = () => new Promise((resolve) => setTimeout(resolve));
  const list = (param: string, value: string) => http.expectOne((req) => req.url === '/api/shop/experiences' && req.params.get(param) === value);

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting(), ExperienceExtrasStore],
    });
    store = TestBed.inject(ExperienceExtrasStore);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('las del mismo tipo de carretera, sin ella misma, y la ficha de la moto', async () => {
    store.load(DETAIL);
    http.expectOne('/api/bikes/b1').flush({ ...DETAIL.guideBike, nickname: 'La Tramuntana' });
    list('category', 'costa-1').flush({ data: [experience('yo', { _id: DETAIL._id }), experience('a'), experience('b'), experience('c')] });
    await tick();

    expect(store.related().map((item) => item.slug)).toEqual(['a', 'b', 'c']);
    expect(store.bike()?.nickname).toBe('La Tramuntana');
  });

  it('si faltan, las completa con las del mismo destino, sin repetir', async () => {
    store.load({ ...DETAIL, guideBike: null });
    list('category', 'costa-1').flush({ data: [experience('a')] });
    await tick();
    list('location', 'soller-2').flush({ data: [experience('a'), experience('yo', { _id: DETAIL._id }), experience('d')] });
    await tick();

    expect(store.related().map((item) => item.slug)).toEqual(['a', 'd']);
  });

  it('si falla, la página se queda sin ello; y otra experiencia olvida lo de la anterior', async () => {
    store.load(DETAIL);
    http.expectOne('/api/bikes/b1').flush(null, { status: 404, statusText: 'Not Found' });
    list('category', 'costa-1').flush(null, { status: 500, statusText: 'Error' });
    await tick();
    expect(store.related()).toEqual([]);
    expect(store.bike()).toBeNull();

    store.load(DETAIL);
    const pending = http.match(() => true);
    store.load(null);
    expect(pending.every((request) => request.cancelled)).toBeTrue();
    await tick();
  });
});
