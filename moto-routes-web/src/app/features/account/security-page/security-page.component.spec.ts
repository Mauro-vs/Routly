import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthStore, SESSION_KEY } from '../../../core/auth/auth.store';
import { SecurityPageComponent } from './security-page.component';

const USER = { id: 'u1', name: 'Marta', email: 'marta@routly.dev', role: 'rider' };

describe('SecurityPageComponent', () => {
  let http: HttpTestingController;

  function render() {
    TestBed.configureTestingModule({
      imports: [SecurityPageComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(SecurityPageComponent);
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => {
    http.verify();
    localStorage.removeItem(SESSION_KEY);
  });

  const settle = () => new Promise((resolve) => setTimeout(resolve));
  const type = (element: HTMLElement, name: string, value: string) => {
    const input = element.querySelector<HTMLInputElement>(`input[formcontrolname="${name}"]`)!;
    input.value = value;
    input.dispatchEvent(new Event('input'));
  };

  it('vacía o débil: los errores, sin llamar a auth', async () => {
    const fixture = render();
    const element: HTMLElement = fixture.nativeElement;
    type(element, 'newPassword', 'corta');
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    expect(element.querySelectorAll('.field-error').length).toBe(2);
    http.expectNone('/auth/password');
  });

  it('cambiada: PATCH /auth/password, la sesión nueva se guarda y lo dice', async () => {
    const fixture = render();
    const element: HTMLElement = fixture.nativeElement;
    type(element, 'currentPassword', 'moto-1234');
    type(element, 'newPassword', 'moto-5678');
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne('/auth/password');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ currentPassword: 'moto-1234', newPassword: 'moto-5678' });
    request.flush({ refreshExpiresIn: 604800, user: USER });
    await settle();
    fixture.detectChanges();
    expect(TestBed.inject(AuthStore).user()?.id).toBe('u1');
    expect(element.querySelector('.form-ok')?.textContent).toContain('Contraseña cambiada');
  });

  it('la actual no coincide: lo dice (un 400 de currentPassword, la sesión sigue)', async () => {
    const fixture = render();
    const element: HTMLElement = fixture.nativeElement;
    type(element, 'currentPassword', 'mala-1234');
    type(element, 'newPassword', 'moto-5678');
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http
      .expectOne('/auth/password')
      .flush({ statusCode: 400, message: 'Validation failed', details: [{ field: 'currentPassword', message: 'x' }] }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('[role="alert"]')?.textContent).toContain('La contraseña actual no es correcta');
  });
});
