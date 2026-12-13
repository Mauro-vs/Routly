import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { ShopExperience } from '../../../../core/api/shop.models';
import { experience } from '../../testing/shop.fixtures';
import { ExperienceCardComponent } from './experience-card.component';

describe('ExperienceCardComponent', () => {
  function render(overrides: Partial<ShopExperience> = {}, inputs: Record<string, unknown> = {}): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(ExperienceCardComponent);
    fixture.componentRef.setInput('experience', experience('a', overrides));
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    fixture.detectChanges();
    return fixture.nativeElement;
  }
  // Sin espacios entre elementos: los separa el CSS
  const text = (element: Element | null) => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('con todo: categoría, km, recorrido, nota, duración, dificultad, guía, fecha y precio', () => {
    const element = render({ rating: { average: 4.6, count: 12, distribution: {} }, nextDepartureSeatsLeft: 2 });

    expect(element.querySelector('a')?.getAttribute('href')).toBe('/experiencias/a');
    expect(text(element.querySelector('.plate'))).toBe('Montaña');
    expect(text(element.querySelector('.km'))).toBe('180 km');
    expect(text(element.querySelector('.where'))).toBe('Jaca hasta Huesca');
    expect(text(element.querySelector('.rating'))).toContain('4,6(12 opiniones)');
    expect(text(element.querySelector('.meta'))).toBe('6 h Media con Pablo Ortega');
    expect(text(element.querySelector('.bottom'))).toContain('Próxima salida20 novQuedan 2');
    expect(text(element.querySelector('.price'))).toContain('89');
  });

  it('sin ruta: ni categoría, ni km, ni recorrido, ni dificultad; la duración se queda', () => {
    const element = render({ route: null });
    for (const selector of ['.plate', '.km', '.where', 'ui-difficulty']) expect(element.querySelector(selector)).withContext(selector).toBeNull();
    expect(text(element.querySelector('.meta'))).toBe('6 hcon Pablo Ortega');
  });

  it('una ruta que vuelve a donde sale enseña una sola ciudad, y sin categoría no hay placa', () => {
    const base = experience('a').route!;
    const element = render({ route: { ...base, category: null, endLocation: base.startLocation } });
    expect(text(element.querySelector('.where'))).toBe('Jaca');
    expect(element.querySelector('.plate')).toBeNull();
  });

  it('sin opiniones (o con cero) no hay estrellas, y sin guía no se nombra a nadie', () => {
    expect(render({ host: null }).querySelector('ui-stars, .host')).toBeNull();
    TestBed.resetTestingModule();
    expect(render({ rating: { average: 0, count: 0, distribution: {} } }).querySelector('ui-stars')).toBeNull();
  });

  it('sin salidas lo dice y no hay precio', () => {
    const element = render({ nextDepartureAt: null, priceFrom: null });
    expect(text(element.querySelector('.bottom'))).toBe('Sin fechas por ahora');
  });

  it('en la lista va tumbada', () => {
    expect(render({}, { layout: 'row' }).classList).toContain('is-row');
    TestBed.resetTestingModule();
    expect(render().classList).not.toContain('is-row');
  });
});
