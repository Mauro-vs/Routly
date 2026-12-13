import { provideHttpClient } from '@angular/common/http';
import { provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { AdminLayoutComponent } from './admin-layout.component';

const KEY = 'routly.nav.rail';

describe('AdminLayoutComponent', () => {
  let stable: () => Promise<void>;

  async function render(compact: boolean): Promise<HTMLElement> {
    spyOn(window, 'matchMedia').and.returnValue({
      matches: compact,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    } as unknown as MediaQueryList);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), provideHttpClient(), provideHttpClientTesting()],
    });
    const fixture = TestBed.createComponent(AdminLayoutComponent);
    stable = () => fixture.whenStable();
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  beforeEach(() => localStorage.removeItem(KEY));
  afterEach(() => localStorage.removeItem(KEY));

  it('el menú se pliega a los iconos, conserva los nombres y se recuerda', async () => {
    const element = await render(false);
    const fold = element.querySelector<HTMLButtonElement>('.side__fold')!;
    fold.click();
    await stable();

    expect(element.querySelector('app-sidebar')?.classList).toContain('is-rail');
    expect(fold.getAttribute('aria-expanded')).toBe('false');
    expect(localStorage.getItem(KEY)).toBe('true');
    const routes = element.querySelector('a.nav__item[href="/routes"]')!;
    expect(routes.textContent).toContain('Rutas');
    expect(routes.parentElement?.querySelector('[role="tooltip"]')?.textContent).toBe('Rutas');
  });

  it('en el cajón del móvil va entero, aunque estuviera plegado', async () => {
    localStorage.setItem(KEY, 'true');
    const element = await render(true);
    expect(element.querySelector('app-sidebar')?.classList).not.toContain('is-rail');
    expect(element.querySelector('.side__fold')).toBeNull();
  });
});
