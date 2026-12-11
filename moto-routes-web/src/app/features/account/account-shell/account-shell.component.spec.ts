import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AuthStore } from '../../../core/auth/auth.store';
import { AccountShellComponent } from './account-shell.component';

describe('AccountShellComponent', () => {
  function links(admin: boolean): string[] {
    TestBed.configureTestingModule({
      imports: [AccountShellComponent],
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: AuthStore, useValue: { isAdmin: () => admin, firstName: () => 'Marta' } }],
    });
    const fixture = TestBed.createComponent(AccountShellComponent);
    fixture.detectChanges();
    return [...(fixture.nativeElement as HTMLElement).querySelectorAll('nav a')].map((link) => link.getAttribute('href') ?? '');
  }

  it('el menú de Mi cuenta: todas las secciones', () => {
    expect(links(false)).toEqual(['/mi-cuenta', '/mi-cuenta/datos', '/mi-cuenta/documento', '/mi-cuenta/entradas', '/mi-cuenta/compras', '/mi-cuenta/seguridad', '/mi-cuenta/privacidad']);
  });

  it('el admin no ve Documento, Entradas ni Compras', () => {
    expect(links(true)).toEqual(['/mi-cuenta', '/mi-cuenta/datos', '/mi-cuenta/seguridad', '/mi-cuenta/privacidad']);
  });
});
