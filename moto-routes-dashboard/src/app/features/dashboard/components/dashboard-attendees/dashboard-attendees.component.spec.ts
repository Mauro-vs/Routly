import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Departure } from '../../../../core/models/departure.model';
import { Attendee } from '../../services/dashboard-insights.service';
import { Block } from '../../services/dashboard-insights.store';
import { DashboardAttendeesComponent } from './dashboard-attendees.component';

describe('DashboardAttendeesComponent', () => {
  let fixture: ComponentFixture<DashboardAttendeesComponent>;

  async function render(seatsBooked: number, attendees: Block<Attendee[]> | null): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    fixture = TestBed.createComponent(DashboardAttendeesComponent);
    fixture.componentRef.setInput('departure', { slug: 'tramuntana', capacity: 10, seatsBooked } as Departure);
    fixture.componentRef.setInput('attendees', attendees);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  it('cuenta las plazas y no enseña a nadie hasta que se pide', async () => {
    const element = await render(3, null);
    let asked = 0;
    fixture.componentInstance.request.subscribe(() => asked++);
    expect(element.querySelector('app-seat-meter')?.textContent?.replace(/\s+/g, ' ').trim()).toBe('3 de 10 plazas');
    expect(element.querySelector('li')).toBeNull();
    element.querySelector('button')!.click();
    expect(asked).toBe(1);
  });

  it('la lista, con el estado de cada entrada, y los que no caben se cuentan', async () => {
    const data = Array.from({ length: 8 }, (_, index): Attendee => ({ ticketId: `t${index}`, fullName: index ? `Rider ${index}` : null, state: 'valid' }));
    const element = await render(8, { status: 'ready', data });
    expect(element.querySelectorAll('li').length).toBe(6);
    expect(element.querySelector('li')?.textContent).toContain('Sin titular');
    expect(element.textContent).toContain('Y 2 más.');
  });

  it('sin ventas no hay nada que pedir; si falla, se puede reintentar', async () => {
    expect((await render(0, null)).querySelector('button')).toBeNull();
    TestBed.resetTestingModule();
    expect((await render(2, { status: 'error', data: null })).querySelector('button')?.textContent).toContain('Reintentar');
  });
});
