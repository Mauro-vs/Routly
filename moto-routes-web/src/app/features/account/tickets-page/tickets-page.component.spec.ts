import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Ticket } from '../../../core/checkout/checkout.models';
import { ticket } from '../../../core/checkout/testing/checkout.fixtures';
import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { TicketsPageComponent } from './tickets-page.component';

// Lejos (se puede cambiar) y mañana (ya no)
const LATER = '2099-06-01T07:00:00.000Z';
const SOON = new Date(Date.now() + 3 * 60 * 60 * 1000).toISOString();

describe('TicketsPageComponent', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render(tickets: Ticket[]) {
    TestBed.configureTestingModule({
      imports: [TicketsPageComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TicketsPageComponent);
    fixture.detectChanges();
    http.expectOne('/payments/tickets/mine?when=upcoming&limit=50').flush({ data: tickets });
    http.expectOne('/api/profile/me').flush(myProfile());
    await refresh(fixture);
    return fixture;
  }

  async function refresh(fixture: ComponentFixture<TicketsPageComponent>) {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const buttons = (element: Element, label: string) => [...element.querySelectorAll('button')].filter((button) => button.textContent?.includes(label));

  it('cada entrada con su titular enmascarado, "Ver QR" y "Cambiar titular"; si ya no se puede, desactivado con el motivo', async () => {
    const fixture = await render([
      ticket({ startAt: LATER }),
      ticket({ _id: 'tkt-2', startAt: SOON }),
      ticket({ _id: 'tkt-3', startAt: LATER, boughtByMe: false }),
    ]);
    const cards = (fixture.nativeElement as HTMLElement).querySelectorAll('li.card');
    expect(cards.length).toBe(3);
    expect(cards[0].textContent).toContain('DNI •••• 678Z');
    expect(cards[0].querySelector('a[href="/mi-cuenta/entradas/tkt-1/qr"]')).not.toBeNull();
    expect(buttons(cards[0], 'Cambiar titular')[0].disabled).toBeFalse();
    expect(buttons(cards[1], 'Cambiar titular')[0].disabled).toBeTrue();
    expect(cards[1].textContent).toContain('hasta 24 horas antes');
    expect(cards[2].textContent).toContain('Solo quien la compró');
  });

  it('"Pasadas" pide las pasadas, sin QR ni cambiar titular', async () => {
    const fixture = await render([]);
    const element: HTMLElement = fixture.nativeElement;
    expect(element.textContent).toContain('No tienes entradas para próximas salidas');
    buttons(element, 'Pasadas')[0].click();
    http.expectOne('/payments/tickets/mine?when=past&limit=50').flush({ data: [ticket({ state: 'checked_in', qrToken: undefined })] });
    await refresh(fixture);
    expect(buttons(element, 'Pasadas')[0].getAttribute('aria-pressed')).toBe('true');
    expect(element.querySelector('li .badge')?.textContent).toContain('Usada');
    expect(buttons(element, 'Cambiar titular').length).toBe(0);
  });

  it('cambiar titular: el modal valida y manda los datos; la entrada se actualiza', async () => {
    const fixture = await render([ticket({ startAt: LATER })]);
    const element: HTMLElement = fixture.nativeElement;
    const dialog = element.querySelector('dialog')!;
    spyOn(dialog, 'showModal').and.callFake(() => dialog.setAttribute('open', ''));
    spyOn(dialog, 'close').and.callFake(() => dialog.removeAttribute('open'));
    buttons(element, 'Cambiar titular')[0].click();
    await refresh(fixture);
    expect(dialog.hasAttribute('open')).toBeTrue();

    const submit = dialog.querySelector<HTMLButtonElement>('button[type="submit"]')!;
    submit.click();
    await refresh(fixture);
    http.expectNone('/payments/tickets/tkt-1/holder');
    expect(dialog.textContent).toContain('Escribe su nombre');

    const type = (name: string, value: string) => {
      const input = dialog.querySelector<HTMLInputElement>(`input[formcontrolname="${name}"]`)!;
      input.value = value;
      input.dispatchEvent(new Event('input'));
    };
    type('fullName', 'Luis Pardo');
    type('email', 'luis@example.com');
    type('documentNumber', '12345678Z');
    submit.click();
    const request = http.expectOne('/payments/tickets/tkt-1/holder');
    expect(request.request.body).toEqual({ fullName: 'Luis Pardo', email: 'luis@example.com', documentType: 'dni', documentNumber: '12345678Z' });
    request.flush({ data: ticket({ startAt: LATER, qrVersion: 2, holder: { fullName: 'Luis Pardo', email: 'luis@example.com', isBuyer: false, documentType: 'dni', documentLast4: '678Z' } }) });
    await refresh(fixture);
    expect(dialog.hasAttribute('open')).toBeFalse();
    expect(element.querySelector('li.card')?.textContent).toContain('Luis Pardo');
  });
});
