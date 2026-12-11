import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { ProfilePageComponent } from './profile-page.component';

describe('ProfilePageComponent', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render() {
    TestBed.configureTestingModule({
      imports: [ProfilePageComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(ProfilePageComponent);
    fixture.detectChanges();
    http.expectOne('/api/profile/me').flush(myProfile(true, { profile: { ...myProfile().profile!, phone: '+34600111222', preferences: { ticketEmails: true, reminders: true, marketing: false, language: 'es' } } }));
    await settle();
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => http.verify());

  const input = (element: HTMLElement, name: string) => element.querySelector<HTMLInputElement>(`[formcontrolname="${name}"]`)!;

  it('rellena el formulario con mi perfil y guarda todo (lo vacío, null)', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    expect(input(element, 'firstName').value).toBe('Marta');
    expect(input(element, 'phone').value).toBe('+34600111222');

    const city = input(element, 'city');
    city.value = 'Huesca';
    city.dispatchEvent(new Event('input'));
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne('/api/profile/me');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body.name).toBe('Marta');
    expect(request.request.body.profile).toEqual(
      jasmine.objectContaining({ firstName: 'Marta', lastName: 'Ruiz Gómez', phone: '+34600111222', city: 'Huesca', birthDate: null, license: null, emergencyContact: null }),
    );
    request.flush(myProfile());
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('.form-ok')?.textContent).toContain('Guardado');
  });

  it('lo que rechaza la API, marcado en su campo', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    http
      .expectOne('/api/profile/me')
      .flush({ statusCode: 400, message: 'x', details: [{ field: 'profile.phone', message: 'Escribe el teléfono con el prefijo' }] }, { status: 400, statusText: 'Bad Request' });
    await settle();
    fixture.detectChanges();
    expect(input(element, 'phone').getAttribute('aria-invalid')).toBe('true');
    expect(element.textContent).toContain('Escribe el teléfono con el prefijo');
  });
});
