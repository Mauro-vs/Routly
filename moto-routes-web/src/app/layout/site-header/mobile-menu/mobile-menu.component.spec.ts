import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { Router, provideRouter } from '@angular/router';

import { MobileMenuComponent } from './mobile-menu.component';

describe('MobileMenuComponent', () => {
  function render() {
    TestBed.configureTestingModule({
      imports: [MobileMenuComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(MobileMenuComponent);
    fixture.detectChanges();
    const element: HTMLElement = fixture.nativeElement;
    return { element, dialog: element.querySelector('dialog') as HTMLDialogElement };
  }

  it('el botón abre la hoja con los enlaces, y la X la cierra', () => {
    const { element, dialog } = render();
    expect(dialog.open).toBeFalse();

    element.querySelector<HTMLButtonElement>('[aria-label="Abrir el menú"]')?.click();
    expect(dialog.open).toBeTrue();
    expect([...dialog.querySelectorAll('nav a')].map((link) => link.getAttribute('href'))).toEqual([
      '/',
      '/experiencias',
      '/#destinos',
      '/#guias',
      '/entrar',
    ]);

    element.querySelector<HTMLButtonElement>('[aria-label="Cerrar el menú"]')?.click();
    expect(dialog.open).toBeFalse();
  });

  it('pulsar el velo la cierra; pulsar dentro, no', () => {
    const { element, dialog } = render();
    element.querySelector<HTMLButtonElement>('[aria-label="Abrir el menú"]')?.click();

    dialog.querySelector<HTMLElement>('.inner')?.click();
    expect(dialog.open).toBeTrue();
    dialog.click();
    expect(dialog.open).toBeFalse();
  });

  it('buscar cierra la hoja y lleva al Shop', () => {
    const { element, dialog } = render();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    element.querySelector<HTMLButtonElement>('[aria-label="Abrir el menú"]')?.click();

    (dialog.querySelector('input') as HTMLInputElement).value = ' costa ';
    dialog.querySelector('form')?.dispatchEvent(new Event('submit'));

    expect(dialog.open).toBeFalse();
    expect(navigate).toHaveBeenCalledWith(['/experiencias'], { queryParams: { buscar: 'costa' } });
  });
});
