import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { MyProfile } from '../../../core/profile/profile.models';
import { myProfile } from '../../../core/profile/testing/profile.fixtures';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { DocumentPageComponent } from './document-page.component';

describe('DocumentPageComponent', () => {
  let http: HttpTestingController;
  const settle = () => new Promise((resolve) => setTimeout(resolve));

  async function render(profile: MyProfile, volver?: string) {
    TestBed.configureTestingModule({
      imports: [DocumentPageComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
    const navigate = spyOn(TestBed.inject(Router), 'navigateByUrl').and.resolveTo(true);
    const fixture = TestBed.createComponent(DocumentPageComponent);
    if (volver) fixture.componentRef.setInput('volver', volver);
    fixture.detectChanges();
    http.expectOne('/api/profile/me').flush(profile);
    await refresh(fixture);
    return { fixture, element: fixture.nativeElement as HTMLElement, navigate };
  }

  async function refresh(fixture: ComponentFixture<DocumentPageComponent>) {
    await settle();
    fixture.detectChanges();
  }

  afterEach(() => http.verify());

  const fill = (element: HTMLElement, number: string, consent: boolean) => {
    const input = element.querySelector<HTMLInputElement>('input[formcontrolname="documentNumber"]')!;
    input.value = number;
    input.dispatchEvent(new Event('input'));
    const box = element.querySelector<HTMLInputElement>('input[formcontrolname="consent"]')!;
    if (box.checked !== consent) box.click();
  };

  it('con documento: solo el tipo y los 4 últimos, y "Cambiar" abre el formulario', async () => {
    const { fixture, element } = await render(myProfile(true));
    expect(element.querySelector('dd.num')?.textContent).toBe('DNI •••• 678Z');
    expect(element.querySelector('form:not([method])')).toBeNull();
    [...element.querySelectorAll('button')].find((button) => button.textContent?.includes('Cambiar'))!.click();
    fixture.detectChanges();
    expect(element.querySelector('form:not([method])')).not.toBeNull();
  });

  it('sin documento: el formulario abierto; sin consentimiento o con la letra mal no se guarda', async () => {
    const { fixture, element } = await render(myProfile(false));
    fill(element, '12345678Z', false);
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    expect(element.textContent).toContain('Sin tu consentimiento');
    fill(element, '12345678A', true);
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    fixture.detectChanges();
    expect(element.querySelector('.field .field-error')?.textContent).toContain('letra');
    http.expectNone('/api/profile/me');
  });

  it('guardar: el documento normalizado con el consentimiento y, con ?volver=, de vuelta al carrito', async () => {
    const { fixture, element, navigate } = await render(myProfile(false), '/carrito?paso=asistentes');
    fill(element, '12.345.678-z', true);
    element.querySelector<HTMLButtonElement>('button[type="submit"]')!.click();
    const request = http.expectOne('/api/profile/me');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ profile: { document: { type: 'dni', number: '12345678Z' }, privacy: { dataProcessingAccepted: true } } });
    request.flush(myProfile(true));
    await refresh(fixture);
    expect(navigate).toHaveBeenCalledWith('/carrito?paso=asistentes');
  });

  it('retirar el consentimiento: avisa antes y la API borra el documento', async () => {
    const { fixture, element } = await render(myProfile(true));
    const dialog = fixture.debugElement.query((node) => node.componentInstance instanceof ConfirmDialogComponent).componentInstance as ConfirmDialogComponent;
    spyOn(dialog, 'open').and.resolveTo(true);
    [...element.querySelectorAll('button')].find((button) => button.textContent?.includes('Retirar'))!.click();
    await settle();
    const request = http.expectOne('/api/profile/me');
    expect(request.request.body).toEqual({ profile: { privacy: { dataProcessingAccepted: false } } });
    request.flush(myProfile(false));
    await refresh(fixture);
    expect(element.querySelector('.form-ok')?.textContent).toContain('hemos borrado tu documento');
  });
});
