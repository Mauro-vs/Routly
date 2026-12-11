import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthStore } from '../../../core/auth/auth.store';
import { ticket } from '../../../core/checkout/testing/checkout.fixtures';
import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { AccountPageComponent } from './account-page.component';

describe('AccountPageComponent (resumen)', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render(admin: boolean, canBuy = true) {
    TestBed.configureTestingModule({
      imports: [AccountPageComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        provideHttpClient(),
        provideHttpClientTesting(),
        { provide: AuthStore, useValue: { isAdmin: () => admin, user: () => ({ id: 'u1' }) } },
      ],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(AccountPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/profile/me').flush(myProfile(canBuy));
    if (!admin) http.expectOne('/payments/tickets/mine?when=upcoming&limit=50').flush({ data: [ticket()] });
    await settle();
    fixture.detectChanges();
    return fixture.nativeElement as HTMLElement;
  }

  afterEach(() => http.verify());

  it('la barra de perfil completado con lo que falta, y mi próxima salida con su QR', async () => {
    const element = await render(false);
    expect(element.querySelector('[role="progressbar"]')?.getAttribute('aria-valuenow')).toBe('70');
    expect(element.textContent).toContain('Te falta: Teléfono');
    expect(element.textContent).toContain('Pirineo en moto');
    expect(element.querySelector('a[href="/mi-cuenta/entradas/tkt-1/qr"]')).not.toBeNull();
    expect(element.querySelector('.form-warning')).toBeNull();
  });

  it('sin poder comprar a mi nombre: el aviso', async () => {
    const element = await render(false, false);
    expect(element.querySelector('.form-warning')?.textContent).toContain('Soy yo');
  });

  it('el admin: sin próxima salida ni documento', async () => {
    const element = await render(true);
    expect(element.textContent).not.toContain('Tu próxima salida');
    expect(element.querySelector('a[href="/mi-cuenta/documento"]')).toBeNull();
  });
});
