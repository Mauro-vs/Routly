import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { FormPageComponent } from './form-page.component';

describe('FormPageComponent', () => {
  it('la barra de guardar sale con los cambios y envía el mismo formulario que la cabecera', async () => {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(FormPageComponent);
    fixture.componentRef.setInput('heading', 'Costa Brava');
    fixture.componentRef.setInput('labels', { singular: 'ruta', plural: 'rutas', gender: 'f' });
    fixture.componentRef.setInput('cancelPath', '/routes');
    fixture.componentRef.setInput('isEdit', true);
    await fixture.whenStable();
    const element: HTMLElement = fixture.nativeElement;
    expect(element.querySelector('.save-bar')).toBeNull();

    fixture.componentRef.setInput('dirty', true);
    await fixture.whenStable();
    const [header, bar] = Array.from(element.querySelectorAll<HTMLButtonElement>('button[type="submit"]'));
    expect(bar!.getAttribute('form')).toBe(header!.getAttribute('form'));
    expect(element.querySelector('.save-bar')?.textContent).toContain('Hay cambios sin guardar.');
  });
});
