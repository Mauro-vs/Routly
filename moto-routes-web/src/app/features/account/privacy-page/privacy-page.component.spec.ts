import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ProfileStore } from '../../../core/profile/profile.store';
import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { PrivacyPageComponent } from './privacy-page.component';

const PREFERENCES = { ticketEmails: true, reminders: true, marketing: false, language: 'es' as const };

describe('PrivacyPageComponent', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render() {
    TestBed.configureTestingModule({
      imports: [PrivacyPageComponent],
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const fixture = TestBed.createComponent(PrivacyPageComponent);
    fixture.detectChanges();
    http.expectOne('/api/profile/me').flush(myProfile(true, { profile: { ...myProfile().profile!, preferences: PREFERENCES } }));
    await settle();
    fixture.detectChanges();
    return fixture;
  }

  afterEach(() => http.verify());

  it('guarda las preferencias (conservando ticketEmails, que no se enseña)', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('[formcontrolname="ticketEmails"]')).toBeNull();
    element.querySelector<HTMLInputElement>('[formcontrolname="marketing"]')!.click();
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne('/api/profile/me');
    expect(request.request.body).toEqual({ profile: { preferences: { ...PREFERENCES, marketing: true } } });
    request.flush(myProfile());
    await settle();
    fixture.detectChanges();
    expect(element.querySelector('.form-ok')).not.toBeNull();
  });

  it('descargar mis datos y qué guardamos del documento', async () => {
    const fixture = await render();
    const element: HTMLElement = fixture.nativeElement;
    const download = spyOn(TestBed.inject(ProfileStore), 'download').and.resolveTo(true);
    [...element.querySelectorAll('button')].find((button) => button.textContent?.includes('Descargar'))!.click();
    expect(download).toHaveBeenCalled();
    expect(element.textContent).toContain('30 días después de la salida');
    expect(element.textContent).toContain('Ahora lo tienes guardado');
  });
});
