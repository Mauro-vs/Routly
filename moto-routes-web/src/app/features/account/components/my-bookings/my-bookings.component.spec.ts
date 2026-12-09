import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { MyBookingsStatus } from '../../../../core/booking/my-bookings.store';
import { MyBooking } from '../../../../core/checkout/checkout.models';
import { MyBookingsComponent } from './my-bookings.component';

const BOOKING: MyBooking = {
  _id: 'bkg-1',
  code: 'RTL-BKG-261209-9QW2M',
  orderId: 'ord-1',
  departureId: 'dep-1',
  experienceId: 'exp-1',
  seats: 2,
  unitPrice: 120,
  totalPrice: 240,
  state: 'confirmed',
  confirmedAt: '2026-12-09T16:04:00.000Z',
  cancelledAt: null,
  createdAt: '2026-12-09T16:00:00.000Z',
  experience: { _id: 'exp-1', title: 'Pirineo en moto', slug: 'pirineo-en-moto' },
  departure: { _id: 'dep-1', slug: 'pirineo-2026-12-13', sku: 'RTL-DEP-261108-7QX2M', startAt: '2026-12-13T07:00:00.000Z', endAt: '2026-12-13T15:00:00.000Z', state: 'scheduled' },
};

describe('MyBookingsComponent', () => {
  function render(bookings: MyBooking[], status: MyBookingsStatus, error: string | null = null) {
    TestBed.configureTestingModule({ imports: [MyBookingsComponent], providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(MyBookingsComponent);
    fixture.componentRef.setInput('bookings', bookings);
    fixture.componentRef.setInput('status', status);
    fixture.componentRef.setInput('error', error);
    fixture.detectChanges();
    return fixture;
  }

  const text = (element: Element | null): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('cada reserva: experiencia, código, fecha, plazas, total y estado', () => {
    const element: HTMLElement = render([BOOKING, { ...BOOKING, _id: 'bkg-2', state: 'pending_payment' }], 'ready').nativeElement;
    const items = element.querySelectorAll('li');
    expect(items.length).toBe(2);
    expect(text(items[0])).toContain('Pirineo en moto');
    expect(text(items[0])).toContain('RTL-BKG-261209-9QW2M');
    expect(text(items[0])).toContain('2 plazas · 240');
    expect(text(items[0].querySelector('.state'))).toBe('Confirmada');
    expect(text(items[1].querySelector('.state'))).toBe('Pendiente de pago');
    expect(items[0].querySelector('a')?.getAttribute('href')).toBe('/experiencias/pirineo-en-moto');
  });

  it('sin reservas lo dice; con error, el motivo y reintentar', () => {
    expect(text(render([], 'ready').nativeElement)).toContain('Aún no tienes reservas');
    TestBed.resetTestingModule();
    const fixture = render([], 'error', 'No hemos podido conectar.');
    let retried = 0;
    fixture.componentInstance.retry.subscribe(() => retried++);
    const element: HTMLElement = fixture.nativeElement;
    expect(text(element.querySelector('[role="alert"]'))).toContain('No hemos podido conectar.');
    element.querySelector<HTMLButtonElement>('[role="alert"] button')!.click();
    expect(retried).toBe(1);
  });
});
