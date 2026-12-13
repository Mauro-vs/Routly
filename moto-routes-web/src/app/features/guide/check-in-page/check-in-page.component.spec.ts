import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { CHECK_IN_POLL_MS } from '../../../core/guide/check-in.store';
import { attendeeList, checkInResult } from '../../../core/guide/testing/guide.fixtures';
import { QR_DETECTOR } from '../qr-scanner/qr-detector';
import { CheckInPageComponent } from './check-in-page.component';

const LIST = '/payments/host/departures/dep-1/attendees';

describe('CheckInPageComponent', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render() {
    TestBed.configureTestingModule({
      imports: [CheckInPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: CHECK_IN_POLL_MS, useValue: 3_600_000 },
        { provide: QR_DETECTOR, useValue: async () => async () => null },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(CheckInPageComponent);
    fixture.componentRef.setInput('departureId', 'dep-1');
    fixture.detectChanges();
    await settle();
    http.expectOne(LIST).flush({ data: attendeeList() });
    await refresh(fixture);
    return fixture;
  }

  async function refresh(fixture: ComponentFixture<CheckInPageComponent>) {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  it('el contador grande (aria-live), el título y la lista con el documento enmascarado', async () => {
    const element: HTMLElement = (await render()).nativeElement;
    const big = element.querySelector('.big')!;
    expect(big.getAttribute('aria-live')).toBe('polite');
    expect(big.textContent?.replace(/\s+/g, ' ')).toContain('0 / 2');
    expect(element.querySelector('h1')?.textContent).toContain('Pirineo en moto');
    expect(element.querySelectorAll('.attendees li').length).toBe(2);
    expect(element.querySelector('.attendees')?.textContent).toContain('NIE •••• 567L');
  });

  it('el código a mano: tarjeta verde con "Deshacer", y la lista se refresca', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    const input = element.querySelector<HTMLInputElement>('input[name="code"]')!;
    input.value = 'rtl-tkt-261209-ab12c';
    input.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    element.querySelector<HTMLButtonElement>('.manual button')!.click();
    const request = http.expectOne('/payments/check-ins');
    expect(request.request.body).toEqual({ ticketCode: 'RTL-TKT-261209-AB12C' });
    request.flush({ data: checkInResult() });
    await settle();
    http.expectOne(LIST).flush({ data: attendeeList({ counters: { checkedIn: 1, valid: 1, sold: 2 } }) });
    await refresh(fixture);
    const card = element.querySelector('.result.ok')!;
    expect(card.textContent).toContain('Marta Ruiz');
    expect([...card.querySelectorAll('button')].some((button) => button.textContent?.includes('Deshacer'))).toBeTrue();
    expect(element.querySelector('.big')?.textContent?.replace(/\s+/g, ' ')).toContain('1 / 2');
    expect(input.value).toBe('');
  });

  it('buscar filtra la lista', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    const search = element.querySelector<HTMLInputElement>('input[type="search"]')!;
    search.value = 'luis';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.querySelectorAll('.attendees li').length).toBe(1);
    search.value = 'nadie';
    search.dispatchEvent(new Event('input'));
    fixture.detectChanges();
    expect(element.textContent).toContain('Nadie coincide');
  });
});
