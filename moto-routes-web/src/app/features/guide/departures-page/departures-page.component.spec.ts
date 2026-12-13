import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { DeparturesPageComponent } from './departures-page.component';

describe('DeparturesPageComponent', () => {
  it('cada salida con "vendidas N / entradas N" y su enlace al check-in', async () => {
    TestBed.configureTestingModule({
      imports: [DeparturesPageComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(DeparturesPageComponent);
    fixture.detectChanges();
    http.expectOne('/payments/host/departures').flush({
      data: [
        {
          departureId: 'dep-1',
          experienceId: 'exp-1',
          hostUserId: 'h1',
          experienceTitle: 'Pirineo en moto',
          departureSku: 'RTL-DEP-261108-7QX2M',
          startAt: '2026-12-13T07:00:00.000Z',
          endAt: '2026-12-13T15:00:00.000Z',
          sold: 12,
          checkedIn: 3,
          pendingPayment: 1,
        },
      ],
    });
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    const card = element.querySelector('a.card')!;
    expect(card.getAttribute('href')).toBe('/guia/salidas/dep-1');
    expect(card.querySelector('.counts')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('vendidas 12 / entradas 3');
    expect(card.textContent).toContain('1 sin pagar');
    // La ocupación llega después, de la API
    expect(card.querySelector('.occupancy')).toBeNull();
    http.expectOne((req) => req.url === '/api/departures').flush([{ _id: 'dep-1', capacity: 16 }]);
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
    expect(card.querySelector('.occupancy')?.textContent).toContain('12 de 16 plazas');
    http.verify();
  });
});
