import { inject } from '@angular/core';
import { CanActivateFn, Router } from '@angular/router';

import { AuthService, LOGIN_PATH } from './auth.service';
import { AuthStore } from './auth.store';

/**
 * Solo con sesión (Mi cuenta). Si hay una guardada sin confirmar, se espera a auth antes de
 * decidir. Sin sesión, al login con la vuelta en `?volver=`.
 */
export const authGuard: CanActivateFn = async (_route, state) => {
  const store = inject(AuthStore);
  const router = inject(Router);

  await inject(AuthService).restore();
  if (store.isLoggedIn()) return true;
  return router.createUrlTree([LOGIN_PATH], { queryParams: { volver: state.url } });
};

/** Solo sin sesión (entrar y registrarse): con sesión no tiene sentido, a Mi cuenta. */
export const guestGuard: CanActivateFn = async () => {
  // inject() solo antes del primer await: después ya no hay contexto de inyección
  const store = inject(AuthStore);
  const router = inject(Router);

  await inject(AuthService).restore();
  return store.isLoggedIn() ? router.createUrlTree(['/mi-cuenta']) : true;
};

/** La vuelta tras entrar: solo rutas propias (`/...`), nunca otra web (`//evil.com`). */
export function safeReturnUrl(value: string | null | undefined): string {
  return value && value.startsWith('/') && !value.startsWith('//') ? value : '/mi-cuenta';
}

/**
 * Solo quien compra (rider y anfitrión): el admin no compra, sin Compras, Entradas ni Documento. Va
 * con authGuard, pero los guards corren a la vez: espera también a la sesión guardada (al recargar
 * /mi-cuenta/compras como admin aún no hay usuario y pasaría).
 */
export const buyerGuard: CanActivateFn = async () => {
  const store = inject(AuthStore);
  const router = inject(Router);

  await inject(AuthService).restore();
  return store.isAdmin() ? router.createUrlTree(['/mi-cuenta']) : true;
};

/** /reserva/:orderId (enlaces viejos y vueltas del banco) → /mi-cuenta/compras/:orderId, con su ?payment_intent= */
export const reservaRedirect: CanActivateFn = (route) =>
  inject(Router).createUrlTree(['/mi-cuenta/compras', route.paramMap.get('orderId')], { queryParams: route.queryParams });

/**
 * Solo el guía: anfitrión o admin (lo demás, al inicio). Va con authGuard, pero los guards corren a
 * la vez: espera también a la sesión guardada (al recargar /guia/... aún no hay usuario).
 */
export const guideGuard: CanActivateFn = async () => {
  const store = inject(AuthStore);
  const router = inject(Router);

  await inject(AuthService).restore();
  return store.canGuide() ? true : router.createUrlTree(['/']);
};
