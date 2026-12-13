import { Type, provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { BikeDetail, ShopImage, ShopRoute } from '../../../core/api/shop.models';
import { PHOTO_CREDITS } from '../../../core/photos/photo-credits';
import { experience } from '../../shop/testing/shop.fixtures';
import { DETAIL, departure } from '../testing/experience.fixtures';
import { BookingBarComponent } from './booking-bar/booking-bar.component';
import { GalleryComponent } from './gallery/gallery.component';
import { GuideBikeComponent } from './guide-bike/guide-bike.component';
import { ItineraryComponent } from './itinerary/itinerary.component';
import { routeStops } from './itinerary/route-stops';
import { RelatedExperiencesComponent } from './related-experiences/related-experiences.component';

/** Las piezas nuevas del detalle */
describe('Secciones del detalle', () => {
  function render<T>(component: Type<T>, inputs: Record<string, unknown> = {}) {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(component);
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement };
  }
  // Sin espacios entre elementos: los separa el CSS
  const text = (element: Element | null | undefined) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  describe('GalleryComponent', () => {
    const images = (count: number): ShopImage[] => Array.from({ length: count }, (_, i) => ({ _id: String(i), url: `https://example.com/${i}.jpg`, alt: `Foto ${i}` }));
    const tiles = (count: number) => {
      const { element } = render(GalleryComponent, { images: images(count), title: 'Calas', seed: 'calas' });
      const result = [element.querySelectorAll('li:not(.extra)').length, element.querySelectorAll('li').length];
      TestBed.resetTestingModule();
      return result;
    };

    it('en el mosaico caben una, dos, tres o cinco; las demás esperan en el visor', () => {
      expect([1, 2, 3, 4, 5, 7].map(tiles)).toEqual([[1, 1], [2, 2], [3, 3], [3, 4], [5, 5], [5, 7]]);
    });

    it('cada foto abre el visor en ella, y el botón, en la primera', () => {
      const { fixture, element } = render(GalleryComponent, { images: images(4), title: 'Calas', seed: 'calas' });
      expect(text(element.querySelector('.all'))).toBe('Ver las 4 fotos');

      document.body.append(element);
      element.querySelectorAll<HTMLButtonElement>('li button')[2]!.click();
      fixture.detectChanges();
      expect(element.querySelector('dialog')?.open).toBeTrue();
      expect(text(element.querySelector('figcaption .num'))).toBe('3 de 4');
      element.querySelector('dialog')?.close();
    });

    it('sin fotos, el paisaje de la marca y nada que abrir', () => {
      const { element } = render(GalleryComponent, { images: [], title: 'Calas', seed: 'calas' });
      expect(element.querySelector('ui-photo svg')).not.toBeNull();
      expect(element.querySelector('button')).toBeNull();
    });
  });

  describe('Itinerario', () => {
    const route: ShopRoute = {
      ...DETAIL.route!,
      distance: 100,
      startLocation: { ...DETAIL.route!.startLocation!, latitude: 0, longitude: 0 },
      endLocation: { ...DETAIL.route!.endLocation!, latitude: 0, longitude: 1 },
      waypoints: [
        { name: 'A', latitude: 0, longitude: 0.25 },
        { name: 'B', latitude: 0, longitude: 0.5 },
      ],
    };

    it('reparte los km de la ruta entre las paradas', () => {
      expect(routeStops(route).map(({ name, km }) => [name, km])).toEqual([['Palma', 0], ['A', 25], ['B', 50], ['Sóller', 100]]);
    });

    it('sin coordenadas de algún punto no se inventa los km de en medio', () => {
      const unknown = { ...route, startLocation: DETAIL.route!.startLocation };
      expect(routeStops(unknown).map(({ km }) => km)).toEqual([0, null, null, 100]);
    });

    it('sin puntos de paso no hay itinerario', () => {
      expect(render(ItineraryComponent, { route: DETAIL.route }).element.querySelector('section')).toBeNull();
    });

    it('enseña la salida, las paradas y la llegada en orden', () => {
      const { element } = render(ItineraryComponent, { route });
      expect([...element.querySelectorAll('li')].map(text)).toEqual(['PalmaSalida', 'Akm 25', 'Bkm 50', 'SóllerLlegada · km 100']);
    });
  });

  describe('GuideBikeComponent', () => {
    const photo = PHOTO_CREDITS.find((credit) => credit.id === 'gs-1250')!;
    const bike = { ...DETAIL.guideBike!, cc: 1254, hp: 136, coverImage: { _id: 'i', url: photo.url, alt: photo.alt } };

    it('la moto con sus cifras y el crédito de la foto; al llegar su ficha, el apodo y lo que lleva', () => {
      const { fixture, element } = render(GuideBikeComponent, { bike });
      expect(text(element.querySelector('h2'))).toBe('BMW R 1250 GS Adventure');
      expect(text(element.querySelector('.facts'))).toContain('1254 cc');
      expect(text(element.querySelector('.credit'))).toContain('Cjp24');
      expect(element.querySelector('.mods')).toBeNull();

      const detail: BikeDetail = { ...bike, nickname: 'La Tramuntana', year: 2022, modifications: [{ _id: 'm', type: 'luggage', title: 'Maletas de aluminio' }] };
      fixture.componentRef.setInput('detail', detail);
      fixture.detectChanges();
      expect(text(element.querySelector('.nickname'))).toBe('«La Tramuntana»');
      expect(text(element.querySelector('.mods'))).toBe('Maletas de aluminio');
    });
  });

  describe('BookingBarComponent', () => {
    it('sin salida elegida, el precio desde y elegir fecha', () => {
      const { fixture, element } = render(BookingBarComponent, { priceFrom: 75 });
      const choose = jasmine.createSpy('choose');
      fixture.componentInstance.choose.subscribe(choose);

      expect(text(element.querySelector('p'))).toContain('desde75');
      element.querySelector('button')?.click();
      expect(text(element.querySelector('button'))).toBe('Elegir fecha');
      expect(choose).toHaveBeenCalled();
    });

    it('con ella, el total y añadir; mientras se añade, no se puede repetir', () => {
      const { fixture, element } = render(BookingBarComponent, { priceFrom: 75, selected: departure('libre'), quantity: 2 });
      const add = jasmine.createSpy('add');
      fixture.componentInstance.add.subscribe(add);

      expect(text(element.querySelector('strong'))).toContain('150');
      element.querySelector('button')?.click();
      expect(add).toHaveBeenCalledTimes(1);
      fixture.componentRef.setInput('adding', true);
      fixture.detectChanges();
      expect(element.querySelector('button')?.disabled).toBeTrue();
    });

    it('ya añadida, lleva al carrito', () => {
      const { element } = render(BookingBarComponent, { selected: departure('libre'), added: true });
      expect(element.querySelector('a')?.getAttribute('href')).toBe('/carrito');
      expect(element.querySelector('button')).toBeNull();
    });
  });

  it('RelatedExperiencesComponent: una tarjeta por experiencia, y sin ninguna, nada', () => {
    expect(render(RelatedExperiencesComponent, { experiences: [experience('a'), experience('b')] }).element.querySelectorAll('app-experience-card').length).toBe(2);
    TestBed.resetTestingModule();
    expect(render(RelatedExperiencesComponent, { experiences: [] }).element.querySelector('section')).toBeNull();
  });
});
