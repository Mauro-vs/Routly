import { Routes } from '@angular/router';

import { authGuard, buyerGuard, guestGuard, guideGuard, reservaRedirect } from './core/auth/auth.guards';

/*
 * Las pantallas de la web pública, cada una en su trozo (carga diferida). Las URL y sus
 * parámetros van en español: /experiencias?categoria=&anfitrion=&ubicacion=&buscar=&pagina=&orden=
 *
 * La cuenta del cliente: /entrar y /registro solo sin sesión (guestGuard), /mi-cuenta y /carrito
 * solo con ella (authGuard). Las dos primeras aceptan ?volver= para volver a donde iba. El carrito
 * lleva su paso en la URL (?paso=carrito|asistentes|pago&pedido=). Una compra es
 * /mi-cuenta/compras/:orderId (y /reserva/:orderId, la de antes, lleva allí). El guía (anfitrión o
 * admin: guideGuard) hace el check-in en /guia/salidas y /guia/salidas/:departureId.
 */
export const routes: Routes = [
  {
    path: '',
    title: 'Salidas guiadas en moto',
    loadComponent: () => import('./features/home/home-page.component').then((m) => m.HomePageComponent),
  },
  {
    path: 'experiencias',
    title: 'Experiencias',
    data: {
      description:
        'Todas las salidas guiadas en moto de Routly: filtra por tipo de carretera, destino y anfitrión, y elige fecha.',
    },
    loadComponent: () => import('./features/shop/shop-page.component').then((m) => m.ShopPageComponent),
  },
  {
    path: 'experiencias/:slug',
    // El título y la descripción los pone el detalle cuando conoce la experiencia
    loadComponent: () =>
      import('./features/experience/experience-page.component').then((m) => m.ExperiencePageComponent),
  },
  {
    path: 'guias/:slug',
    // Como el detalle: el título lo pone la ficha cuando conoce al guía
    loadComponent: () => import('./features/guide/guide-page.component').then((m) => m.GuidePageComponent),
  },
  {
    path: 'entrar',
    title: 'Entrar',
    canActivate: [guestGuard],
    loadComponent: () => import('./features/account/login-page/login-page.component').then((m) => m.LoginPageComponent),
  },
  {
    path: 'registro',
    title: 'Crear cuenta',
    canActivate: [guestGuard],
    loadComponent: () =>
      import('./features/account/register-page/register-page.component').then((m) => m.RegisterPageComponent),
  },
  {
    // El QR a pantalla completa: fuera del marco de Mi cuenta
    path: 'mi-cuenta/entradas/:ticketId/qr',
    title: 'Tu entrada',
    canActivate: [authGuard, buyerGuard],
    loadComponent: () =>
      import('./features/account/ticket-qr-page/ticket-qr-page.component').then((m) => m.TicketQrPageComponent),
  },
  {
    path: 'mi-cuenta',
    canActivate: [authGuard],
    loadComponent: () => import('./features/account/account-shell/account-shell.component').then((m) => m.AccountShellComponent),
    children: [
      {
        path: '',
        title: 'Mi cuenta',
        loadComponent: () => import('./features/account/account-page/account-page.component').then((m) => m.AccountPageComponent),
      },
      {
        path: 'datos',
        title: 'Tus datos',
        loadComponent: () => import('./features/account/profile-page/profile-page.component').then((m) => m.ProfilePageComponent),
      },
      {
        path: 'documento',
        title: 'Tu documento',
        canActivate: [buyerGuard],
        loadComponent: () => import('./features/account/document-page/document-page.component').then((m) => m.DocumentPageComponent),
      },
      {
        path: 'seguridad',
        title: 'Seguridad',
        loadComponent: () => import('./features/account/security-page/security-page.component').then((m) => m.SecurityPageComponent),
      },
      {
        path: 'privacidad',
        title: 'Privacidad',
        loadComponent: () => import('./features/account/privacy-page/privacy-page.component').then((m) => m.PrivacyPageComponent),
      },
      {
        path: 'entradas',
        title: 'Mis entradas',
        canActivate: [buyerGuard],
        loadComponent: () => import('./features/account/tickets-page/tickets-page.component').then((m) => m.TicketsPageComponent),
      },
      {
        path: 'compras',
        title: 'Mis compras',
        canActivate: [buyerGuard],
        loadComponent: () => import('./features/account/orders-page/orders-page.component').then((m) => m.OrdersPageComponent),
      },
      {
        path: 'compras/:orderId',
        title: 'Tu compra',
        canActivate: [buyerGuard],
        loadComponent: () =>
          import('./features/account/order-detail-page/order-detail-page.component').then((m) => m.OrderDetailPageComponent),
      },
    ],
  },
  {
    path: 'carrito',
    title: 'Tu carrito',
    canActivate: [authGuard],
    loadComponent: () => import('./features/cart/cart-page/cart-page.component').then((m) => m.CartPageComponent),
  },
  {
    path: 'guia/salidas',
    title: 'Mis salidas',
    canActivate: [authGuard, guideGuard],
    loadComponent: () => import('./features/guide/departures-page/departures-page.component').then((m) => m.DeparturesPageComponent),
  },
  {
    path: 'guia/salidas/:departureId',
    title: 'Check-in',
    canActivate: [authGuard, guideGuard],
    loadComponent: () => import('./features/guide/check-in-page/check-in-page.component').then((m) => m.CheckInPageComponent),
  },
  {
    path: 'reserva/:orderId',
    canActivate: [reservaRedirect],
    children: [],
  },
  {
    path: 'creditos',
    title: 'Créditos de las fotos',
    loadComponent: () => import('./features/credits/credits-page.component').then((m) => m.CreditsPageComponent),
  },
  {
    path: '**',
    title: 'Página no encontrada',
    loadComponent: () => import('./features/not-found/not-found-page.component').then((m) => m.NotFoundPageComponent),
  },
];
