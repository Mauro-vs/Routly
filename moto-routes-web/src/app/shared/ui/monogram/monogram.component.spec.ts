import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { MonogramComponent } from './monogram.component';

describe('MonogramComponent', () => {
  function render(name: string): HTMLElement {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(MonogramComponent);
    fixture.componentRef.setInput('name', name);
    fixture.detectChanges();
    return fixture.nativeElement;
  }

  it('las iniciales del nombre y del último apellido', () => {
    expect(render('Lucía Ferrer').dataset['initials']).toBe('LF');
  });

  it('es decorativo: ni texto ni sitio para el lector de pantalla', () => {
    const element = render('Pablo');
    expect(element.dataset['initials']).toBe('P');
    expect(element.textContent).toBe('');
    expect(element.getAttribute('aria-hidden')).toBe('true');
  });
});
