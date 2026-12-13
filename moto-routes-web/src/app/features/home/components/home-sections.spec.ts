import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { review } from '../../reviews/testing/reviews.fixtures';
import { homeExperience, rating } from '../testing/home.fixtures';
import { ClosingBannerComponent } from './closing-banner/closing-banner.component';
import { FeaturedExperiencesComponent } from './featured-experiences/featured-experiences.component';
import { HomeStatsComponent } from './home-stats/home-stats.component';
import { HostCardComponent } from './host-card/host-card.component';
import { HowItWorksComponent } from './how-it-works/how-it-works.component';
import { RiderReviewsComponent } from './rider-reviews/rider-reviews.component';

/** Las secciones nuevas del Home: con datos, sin ellos y cargando. */
describe('Secciones del Home', () => {
  function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(component);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement;
  }
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim();

  describe('HomeStatsComponent', () => {
    const stats = { experiences: 12, destinations: 8, km: 940, rating: 4.25, partial: false };
    const figures = (element: HTMLElement) => [...element.querySelectorAll('.kpi')].map((kpi) => text(kpi.querySelector('dd')));

    it('las cuatro cifras', () => {
      expect(figures(render(HomeStatsComponent, { stats }))).toEqual(['12', '8', '940km', '4,3de 5']);
    });

    it('sin opiniones no hay nota, y con datos parciales lo contado es un mínimo', () => {
      const element = render(HomeStatsComponent, { stats: { ...stats, km: 12400, rating: null, partial: true } });
      expect(figures(element)).toEqual(['12', '+8', '+12.400km']);
    });

    it('cargando, huecos; sin experiencias, nada', () => {
      expect(render(HomeStatsComponent, { stats, loading: true }).querySelectorAll('ui-skeleton').length).toBe(8);
      TestBed.resetTestingModule();
      expect(text(render(HomeStatsComponent, { stats: { ...stats, experiences: 0 } }))).toBe('');
    });
  });

  describe('FeaturedExperiencesComponent', () => {
    it('cada tarjeta lleva al detalle con su categoría, nota, duración y precio', () => {
      const element = render(FeaturedExperiencesComponent, { experiences: [homeExperience('a', { rating: rating(4.5, 7) })] });
      const card = element.querySelector('a.card');

      expect(card?.getAttribute('href')).toBe('/experiencias/experiencia-a');
      expect(text(card)).toContain('Montaña');
      expect(text(card)).toContain('4,5');
      expect(text(card)).toContain('(7 opiniones)');
      expect(text(card)).toContain('5 h');
      expect(text(card)).toContain('desde 89');
    });

    it('sin nota, sin ruta y sin precio se queda en el título', () => {
      const bare = homeExperience('b', { route: null, priceFrom: null, nextDepartureAt: null });
      const element = render(FeaturedExperiencesComponent, { experiences: [bare] });

      expect(element.querySelector('.badge')).toBeNull();
      expect(element.querySelector('ui-stars')).toBeNull();
      expect(text(element.querySelector('.facts'))).toBe('5 h');
    });

    it('cargando, el mosaico de huecos; sin experiencias, nada', () => {
      const loading = render(FeaturedExperiencesComponent, { experiences: [], loading: true });
      expect(loading.querySelector('section')?.getAttribute('aria-busy')).toBe('true');
      expect(loading.querySelectorAll('ui-skeleton').length).toBe(5);
      TestBed.resetTestingModule();
      expect(render(FeaturedExperiencesComponent, { experiences: [] }).querySelector('section')).toBeNull();
    });
  });

  describe('RiderReviewsComponent', () => {
    it('la opinión, quién la escribe y la experiencia de la que habla', () => {
      const element = render(RiderReviewsComponent, { reviews: [{ review: review('r1'), experience: homeExperience('a') }] });

      expect(text(element)).toContain('Inolvidable');
      expect(text(element)).toContain('Rider r1');
      expect(element.querySelector('footer a')?.getAttribute('href')).toBe('/experiencias/experiencia-a');
    });

    it('un usuario borrado es "Un rider", y sin opiniones no hay sección', () => {
      const element = render(RiderReviewsComponent, { reviews: [{ review: review('r1', { user: null }), experience: homeExperience('a') }] });
      expect(text(element)).toContain('Un rider');
      TestBed.resetTestingModule();
      expect(render(RiderReviewsComponent, { reviews: [] }).querySelector('section')).toBeNull();
    });
  });

  it('HostCardComponent: lleva a la ficha, con monograma y sin biografía si no la tiene', () => {
    const element = render(HostCardComponent, { name: 'Lucía Ferrer', count: 1, seed: 'lucia', link: ['/guias', 'lucia-1'] });

    expect(element.querySelector('a')?.getAttribute('href')).toBe('/guias/lucia-1');
    expect(element.querySelector('ui-monogram')?.getAttribute('data-initials')).toBe('LF');
    expect(text(element)).toContain('1 experiencia');
    expect(element.querySelector('.bio')).toBeNull();
  });

  it('HowItWorksComponent: los tres pasos, en orden', () => {
    expect([...render(HowItWorksComponent).querySelectorAll('h3')].map(text)).toEqual(['Elige ruta y fecha', 'Reserva y paga', 'Enseña tu QR y rueda']);
  });

  it('ClosingBannerComponent: la foto con su crédito y el enlace al Shop', () => {
    const element = render(ClosingBannerComponent);
    expect(text(element.querySelector('.credit'))).toContain('Yury Kirillov');
    expect(element.querySelector('.btn-primary')?.getAttribute('href')).toBe('/experiencias');
  });
});
