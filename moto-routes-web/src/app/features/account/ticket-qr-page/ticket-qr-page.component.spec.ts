import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Ticket } from '../../../core/checkout/checkout.models';
import { ticket } from '../../../core/checkout/testing/checkout.fixtures';
import { QR_RENDERER, TicketQrPageComponent } from './ticket-qr-page.component';

describe('TicketQrPageComponent', () => {
  let http: HttpTestingController;
  let rendered: string[];
  let lock: { release: jasmine.Spy };
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render(found: Ticket) {
    rendered = [];
    lock = { release: jasmine.createSpy('release').and.resolveTo() };
    const wakeLock = { request: jasmine.createSpy('request').and.resolveTo(lock) };
    Object.defineProperty(navigator, 'wakeLock', { value: wakeLock, configurable: true });
    TestBed.configureTestingModule({
      imports: [TicketQrPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: QR_RENDERER, useValue: async (text: string) => (rendered.push(text), 'data:image/png;base64,QR') },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(TicketQrPageComponent);
    fixture.componentRef.setInput('ticketId', 'tkt-1');
    fixture.detectChanges();
    http.expectOne('/payments/tickets/tkt-1').flush({ data: found });
    await settle();
    await settle();
    fixture.detectChanges();
    return { fixture, element: fixture.nativeElement as HTMLElement, wakeLock };
  }

  afterEach(() => {
    http.verify();
    delete (navigator as unknown as Record<string, unknown>)['wakeLock'];
  });

  it('el QR del token, el código debajo y la pantalla encendida (se suelta al salir)', async () => {
    const { fixture, element, wakeLock } = await render(ticket());
    expect(rendered).toEqual([ticket().qrToken!]);
    expect(element.querySelector('img')?.getAttribute('src')).toBe('data:image/png;base64,QR');
    expect(element.querySelector('img')?.getAttribute('alt')).toContain('RTL-TKT-261209-AB12C');
    expect(element.querySelector('.code')?.textContent).toBe('RTL-TKT-261209-AB12C');
    expect(wakeLock.request).toHaveBeenCalledWith('screen');
    fixture.destroy();
    expect(lock.release).toHaveBeenCalled();
  });

  it('ya usada: sin QR y lo dice', async () => {
    const { element } = await render(ticket({ state: 'checked_in', qrToken: undefined }));
    expect(element.querySelector('img')).toBeNull();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('ya ha entrado');
  });
});
