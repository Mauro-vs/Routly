import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { ActivatedRouteSnapshot, Router, RouterStateSnapshot, UrlTree, convertToParamMap, provideRouter } from '@angular/router';

import { authGuard, buyerGuard, guestGuard, reservaRedirect, safeReturnUrl } from './auth.guards';
import { AuthService } from './auth.service';
import { AuthStore } from './auth.store';

describe('guards de la cuenta', () => {
  let loggedIn: boolean;

  beforeEach(() => {
    loggedIn = false;
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: AuthService, useValue: { restore: () => Promise.resolve() } },
        { provide: AuthStore, useValue: { isLoggedIn: () => loggedIn } },
      ],
    });
  });

  const run = (guard: typeof authGuard, url = '/mi-cuenta') =>
    TestBed.runInInjectionContext(() =>
      guard({} as ActivatedRouteSnapshot, { url } as RouterStateSnapshot),
    ) as Promise<boolean | UrlTree>;

  it('authGuard: sin sesión, al login con la vuelta', async () => {
    const result = await run(authGuard);
    expect(result instanceof UrlTree).toBeTrue();
    expect(result.toString()).toBe('/entrar?volver=%2Fmi-cuenta');
  });

  it('authGuard: con sesión, pasa', async () => {
    loggedIn = true;
    expect(await run(authGuard)).toBeTrue();
  });

  it('guestGuard: con sesión, a Mi cuenta', async () => {
    loggedIn = true;
    expect((await run(guestGuard, '/entrar')).toString()).toBe('/mi-cuenta');
  });

  it('solo vuelve a rutas propias', () => {
    expect(safeReturnUrl('/experiencias/ruta-1')).toBe('/experiencias/ruta-1');
    expect(safeReturnUrl('//evil.com')).toBe('/mi-cuenta');
    expect(safeReturnUrl('https://evil.com')).toBe('/mi-cuenta');
    expect(safeReturnUrl(undefined)).toBe('/mi-cuenta');
  });
});

describe('reservaRedirect y buyerGuard', () => {
  let admin: boolean;

  beforeEach(() => {
    admin = false;
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideRouter([]), { provide: AuthStore, useValue: { isAdmin: () => admin } }],
    });
  });

  const url = (tree: unknown) => TestBed.inject(Router).serializeUrl(tree as UrlTree);

  it('/reserva/:orderId lleva a /mi-cuenta/compras/:orderId con su query (la vuelta del banco)', () => {
    const route = { paramMap: convertToParamMap({ orderId: 'ord-1' }), queryParams: { payment_intent: 'pi_1', redirect_status: 'succeeded' } };
    const tree = TestBed.runInInjectionContext(() => reservaRedirect(route as unknown as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
    expect(url(tree)).toBe('/mi-cuenta/compras/ord-1?payment_intent=pi_1&redirect_status=succeeded');
  });

  it('Compras, Entradas y Documento: el admin vuelve a Mi cuenta', () => {
    const run = () => TestBed.runInInjectionContext(() => buyerGuard({} as ActivatedRouteSnapshot, {} as RouterStateSnapshot));
    expect(run()).toBeTrue();
    admin = true;
    expect(url(run())).toBe('/mi-cuenta');
  });
});
