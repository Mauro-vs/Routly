import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DatePlateComponent } from '../../shared/ui/date-plate/date-plate.component';
import { NotFoundPageComponent } from '../not-found/not-found-page.component';
import { AuthLayoutComponent } from './auth-layout/auth-layout.component';

describe('Piezas de presentación de la fase 5', () => {
  beforeEach(() => TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] }));

  it('AuthLayoutComponent: la foto que se pide, con su crédito y la frase', () => {
    const fixture = TestBed.createComponent(AuthLayoutComponent);
    fixture.componentRef.setInput('photoId', 'pirineo-cumbres');
    fixture.componentRef.setInput('phrase', 'Tu primer puerto empieza aquí');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('.credit')?.textContent).toContain('Carles Rabada');
    expect(element.textContent).toContain('Tu primer puerto empieza aquí');
  });

  it('NotFoundPageComponent: lo dice y ofrece por dónde seguir', () => {
    const fixture = TestBed.createComponent(NotFoundPageComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('h1')?.textContent).toContain('no lleva a ninguna parte');
    expect([...element.querySelectorAll('.ways a')].map((link) => link.getAttribute('href'))).toEqual(['/experiencias', '/']);
  });

  it('DatePlateComponent: el día de la península, aunque en UTC sea otro', () => {
    const fixture = TestBed.createComponent(DatePlateComponent);
    fixture.componentRef.setInput('date', '2026-12-13T23:30:00.000Z');
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;

    expect(element.querySelector('strong')?.textContent).toBe('14');
    expect(element.textContent).toContain('dic');
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });
});
