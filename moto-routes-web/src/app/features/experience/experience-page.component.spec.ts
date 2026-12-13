import { ViewportScroller } from '@angular/common';
import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Title } from '@angular/platform-browser';
import { Router, provideRouter, withComponentInputBinding } from '@angular/router';
import { RouterTestingHarness } from '@angular/router/testing';

import { AuthStore } from '../../core/auth/auth.store';
import { cart, cartItem } from '../../core/cart/testing/cart.fixtures';
import { ExperiencePageComponent } from './experience-page.component';
import { DEPARTURES, DETAIL, flushDetail } from './testing/experience.fixtures';

describe('ExperiencePageComponent', () => {
  let http: HttpTestingController;
  let harness: RouterTestingHarness;

  beforeEach(async () => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([{ path: 'experiencias/:slug', component: ExperiencePageComponent }], withComponentInputBinding()),
        provideHttpClient(),
        provideHttpClientTesting(),
      ],
    });
    http = TestBed.inject(HttpTestingController);
    harness = await RouterTestingHarness.create();
  });

  afterEach(() => {
    // Las opiniones, el bloque Routly IA, las parecidas y la ficha de la moto tienen sus propios tests:
    // aquí sus peticiones se tiran
    http.match(({ url }) => url.includes('/reviews') || url.startsWith('/ai') || url.startsWith('/api/bikes/') || url === '/api/shop/experiences');
    http.verify();
  });

  async function open(url: string, flush: (http: HttpTestingController) => void = flushDetail): Promise<HTMLElement> {
    await harness.navigateByUrl(url);
    flush(http);
    await new Promise((resolve) => setTimeout(resolve));
    await harness.fixture.whenStable();
    harness.detectChanges();
    return harness.routeNativeElement as HTMLElement;
  }

  const text = (element: Element | null | undefined): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('enseña la sección de opiniones y enlaza la ficha del guía', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`);
    expect(element.querySelector('app-reviews-section #opiniones-titulo')?.textContent).toContain('Opiniones');
    const links = [...element.querySelectorAll('.host a')].map((link) => link.getAttribute('href'));
    expect(links).toContain('/guias/lucia-ferrer-1');
  });

  it('la ruta con opiniones en sus experiencias enseña su nota', async () => {
    const rated = { ...DETAIL, route: { ...DETAIL.route!, rating: { average: 4.6, count: 12, distribution: {} } } };
    const element = await open(`/experiencias/${DETAIL.slug}`, (http) => flushDetail(http, { detail: rated }));
    expect(text(element.querySelector('.route-rating'))).toContain('Esta ruta: 4,6 en 12 opiniones de sus experiencias');
  });

  it('pone el nombre de la experiencia en la pestaña', async () => {
    await open(`/experiencias/${DETAIL.slug}`);
    expect(TestBed.inject(Title).getTitle()).toBe('Calas de Mallorca en moto · Routly');
  });

  it('un título largo (cerca del máximo de 120) va más pequeño; uno normal, no', async () => {
    const normal = await open(`/experiencias/${DETAIL.slug}`);
    expect(normal.querySelector('h1')?.classList).not.toContain('is-long');

    const long = { ...DETAIL, slug: 'larga-1', title: 'Travesía completa de los Pirineos del Cantábrico al Mediterráneo por puertos de primera' };
    const element = await open('/experiencias/larga-1', (http) => flushDetail(http, { detail: long }));
    expect(element.querySelector('h1')?.classList).toContain('is-long');
  });

  it('enseña la ruta, el anfitrión con enlace a sus experiencias y lo práctico', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`);

    expect(text(element.querySelector('h1'))).toBe('Calas de Mallorca en moto');
    expect(text(element.querySelector('.route-sign'))).toContain('Palma');
    expect(text(element.querySelector('.route-sign'))).toContain('Sóller');
    expect(text(element.querySelector('.route-sign'))).toContain('120');
    expect(text(element)).toContain('Guía en Mallorca desde 2015.');
    expect(element.querySelector('a[href="/experiencias?anfitrion=lucia-ferrer-1"]')).not.toBeNull();
    expect(text(element)).toContain("Plaça d'Espanya, Palma");
    expect(text(element)).toContain('Español');
    expect(text(element)).toContain('De 2 a 6');
    expect(text(element)).toContain('BMW R 1250 GS');
  });

  it('las salidas son un grupo de opciones; la completa se ve, pero no se puede elegir', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`);
    const group = element.querySelector('[role="radiogroup"]');
    const radios = [...element.querySelectorAll<HTMLInputElement>('input[type="radio"]')];

    expect(group?.getAttribute('aria-labelledby')).toBeTruthy();
    expect(radios.length).toBe(2);
    expect(radios[0].disabled).toBeTrue();
    expect(text(radios[0].closest('label'))).toContain('Completa');
    expect(radios[1].disabled).toBeFalse();
    expect(text(radios[1].closest('label'))).toContain('6 plazas libres');
  });

  it('elegir una salida la escribe en la URL', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);

    element.querySelectorAll<HTMLInputElement>('input[type="radio"]')[1].click();

    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: { salida: 'salida-libre' } }));
  });

  const addButton = (element: HTMLElement) =>
    [...element.querySelectorAll('button')].find((button) => text(button).startsWith('Añadir al carrito')) as HTMLButtonElement;

  it('con la salida en la URL queda elegida, con su selector de plazas', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}?salida=salida-libre`);
    const radios = element.querySelectorAll<HTMLInputElement>('input[type="radio"]');

    expect(radios[1].checked).toBeTrue();
    expect(addButton(element).disabled).toBeFalse();
    const options = [...element.querySelectorAll<HTMLOptionElement>('.seats option')].map((option) => option.value);
    expect(options).toEqual(['1', '2', '3', '4', '5', '6']);
  });

  it('sin sesión, "Añadir al carrito" lleva a entrar con la vuelta a esta página', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}?salida=salida-libre`);
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    addButton(element).click();
    expect(navigate).toHaveBeenCalledWith(['/entrar'], { queryParams: { volver: `/experiencias/${DETAIL.slug}?salida=salida-libre` } });
  });

  it('con sesión, añade las plazas elegidas y avisa con el enlace al carrito', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}?salida=salida-libre`);
    TestBed.inject(AuthStore).setUser({ id: 'u1', name: 'Lucía Pérez', email: 'l@routly.dev', role: 'rider' });
    TestBed.tick();
    http.expectOne('/api/cart').flush({ data: cart() });

    const select = element.querySelector<HTMLSelectElement>('.seats select')!;
    select.value = '2';
    select.dispatchEvent(new Event('change'));
    addButton(element).click();

    const request = http.expectOne('/api/cart/items');
    expect(request.request.body).toEqual({ departureId: DEPARTURES[1]._id, quantity: 2 });
    request.flush({ data: cart([cartItem('a', { quantity: 2, subtotal: 240 })]) }, { status: 201, statusText: 'Created' });
    await new Promise((resolve) => setTimeout(resolve));
    harness.detectChanges();
    expect(text(element.querySelector('.reason'))).toContain('Añadido a tu carrito');
    expect(element.querySelector('.reason a')?.getAttribute('href')).toBe('/carrito');
  });

  it('si no quedan tantas plazas, lo dice', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}?salida=salida-libre`);
    TestBed.inject(AuthStore).setUser({ id: 'u1', name: 'Lucía Pérez', email: 'l@routly.dev', role: 'rider' });
    TestBed.tick();
    http.expectOne('/api/cart').flush({ data: cart() });

    addButton(element).click();
    http.expectOne('/api/cart/items').flush(
      { statusCode: 409, message: 'x', code: 'NOT_ENOUGH_SEATS', details: [{ field: 'quantity', message: 'only 0 seats left' }] },
      { status: 409, statusText: 'Conflict' },
    );
    await new Promise((resolve) => setTimeout(resolve));
    harness.detectChanges();
    expect(text(element.querySelector('.form-error'))).toBe('Ya no quedan plazas en esa salida.');
  });

  it('en el móvil, elegir fecha baja a las salidas sin cambiar de página', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`);
    const scroll = spyOn(TestBed.inject(ViewportScroller), 'scrollToAnchor');
    const bar = element.querySelector('app-booking-bar') as HTMLElement;

    bar.querySelector('button')?.click();
    expect(scroll).toHaveBeenCalledOnceWith('salidas-titulo');
    expect(element.querySelector('#salidas-titulo')).not.toBeNull();
  });

  it('sin salidas, lo dice', async () => {
    const element = await open(`/experiencias/${DETAIL.slug}`, (http) => flushDetail(http, { departures: [] }));
    expect(text(element)).toContain('Aún no hay salidas programadas');
    expect(element.querySelector('[role="radiogroup"]')).toBeNull();
  });

  it('una experiencia que no existe lo dice y lleva al Shop', async () => {
    const element = await open('/experiencias/no-existe', (http) => {
      http.expectOne('/api/shop/experiences/no-existe').flush(null, { status: 404, statusText: 'Not Found' });
      http.expectOne('/api/shop/experiences/no-existe/departures').flush(null, { status: 404, statusText: 'Not Found' });
    });

    expect(text(element)).toContain('No hemos encontrado esta experiencia');
    expect(element.querySelector('a[href="/experiencias"]')).not.toBeNull();
  });
});
