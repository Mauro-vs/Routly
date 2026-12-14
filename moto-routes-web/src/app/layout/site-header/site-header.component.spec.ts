import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthStore } from '../../core/auth/auth.store';
import { cart, cartItem } from '../../core/cart/testing/cart.fixtures';
import { ThemeService } from '../../core/services/theme.service';
import { SiteHeaderComponent } from './site-header.component';

describe('SiteHeaderComponent', () => {
  function render(overlay = false) {
    TestBed.configureTestingModule({
      imports: [SiteHeaderComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(SiteHeaderComponent);
    fixture.componentRef.setInput('overlay', overlay);
    fixture.detectChanges();
    return fixture;
  }

  it('lleva al inicio desde el logo y tiene Experiencias, Destinos y Guías (secciones del Home)', () => {
    const element: HTMLElement = render().nativeElement;
    const links = [...element.querySelectorAll('a:not(dialog a)')].map((link) => [link.textContent?.trim(), link.getAttribute('href')]);

    expect(links).toEqual([
      ['', '/'],
      ['Experiencias', '/experiencias'],
      ['Destinos', '/#destinos'],
      ['Guías', '/#guias'],
      ['Entrar', '/entrar'],
    ]);
    expect(element.querySelector('a')?.getAttribute('aria-label')).toBe('Routly, ir al inicio');
  });

  it('con sesión, el enlace de la cuenta lleva a Mi cuenta con el nombre del cliente', () => {
    const fixture = render();
    TestBed.inject(AuthStore).setUser({ id: 'u1', name: 'Lucía Pérez', email: 'l@routly.dev', role: 'rider' });
    fixture.detectChanges();

    const account: HTMLAnchorElement = fixture.nativeElement.querySelector('a.account');
    expect(account.getAttribute('href')).toBe('/mi-cuenta');
    expect(account.textContent?.trim()).toBe('Lucía');
    expect(account.getAttribute('aria-label')).toBe('Mi cuenta, Lucía');
  });

  it('"Mis salidas" solo para el anfitrión y el admin', () => {
    const fixture = render();
    const guide = () => [...(fixture.nativeElement as HTMLElement).querySelectorAll('nav a')].find((link) => link.textContent?.includes('Mis salidas'));
    TestBed.inject(AuthStore).setUser({ id: 'u1', name: 'Lucía Pérez', email: 'l@routly.dev', role: 'rider' });
    fixture.detectChanges();
    expect(guide()).toBeUndefined();
    TestBed.inject(AuthStore).setUser({ id: 'u2', name: 'Pablo Guía', email: 'p@routly.dev', role: 'host' });
    fixture.detectChanges();
    expect(guide()?.getAttribute('href')).toBe('/guia/salidas');
    TestBed.inject(HttpTestingController).match(() => true);
  });

  it('con sesión, el carrito con sus plazas en la insignia; sin plazas, sin insignia', async () => {
    const fixture = render();
    TestBed.inject(AuthStore).setUser({ id: 'u1', name: 'Lucía Pérez', email: 'l@routly.dev', role: 'rider' });
    fixture.detectChanges();
    const link = (): HTMLAnchorElement => fixture.nativeElement.querySelector('a.cart');
    expect(link().getAttribute('href')).toBe('/carrito');
    expect(link().querySelector('.badge')).toBeNull();
    expect(link().getAttribute('aria-label')).toBe('Carrito, vacío');

    TestBed.inject(HttpTestingController).expectOne('/api/cart').flush({ data: cart([cartItem('a', { quantity: 3, subtotal: 360 })]) });
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(link().querySelector('.badge')?.textContent?.trim()).toBe('3');
    expect(link().getAttribute('aria-label')).toBe('Carrito, 3 plazas');
  });

  it('sin sesión no hay carrito', () => {
    expect(render().nativeElement.querySelector('a.cart')).toBeNull();
  });

  it('el botón de tema dice a qué tema cambia y lo cambia', () => {
    const fixture = render();
    const theme = TestBed.inject(ThemeService);
    const button: HTMLButtonElement = fixture.nativeElement.querySelector('button');
    const before = theme.theme();

    expect(button.getAttribute('aria-label')).toBe(before === 'dark' ? 'Cambiar a tema claro' : 'Cambiar a tema oscuro');
    button.click();
    fixture.detectChanges();

    expect(theme.theme()).not.toBe(before);
    theme.toggle();
  });

  it('sobre la foto del Home va transparente', () => {
    expect(render(true).nativeElement.classList).toContain('is-overlay');
  });

  it('al bajar de los 24 px del centinela toma el fondo de la banda, y al volver arriba lo suelta', () => {
    let notify: (visible: boolean) => void = () => undefined;
    const original = window.IntersectionObserver;
    window.IntersectionObserver = class {
      constructor(callback: IntersectionObserverCallback) {
        notify = (visible) => callback([{ isIntersecting: visible } as IntersectionObserverEntry], this as unknown as IntersectionObserver);
      }
      observe(): void {}
      disconnect(): void {}
    } as unknown as typeof IntersectionObserver;
    try {
      const fixture = render(true);
      const header: HTMLElement = fixture.nativeElement;
      notify(false);
      fixture.detectChanges();
      expect(header.classList).toContain('is-scrolled');
      notify(true);
      fixture.detectChanges();
      expect(header.classList).not.toContain('is-scrolled');
    } finally {
      window.IntersectionObserver = original;
    }
  });
});
