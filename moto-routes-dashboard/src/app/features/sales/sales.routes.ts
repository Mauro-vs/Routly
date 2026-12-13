import { Routes } from '@angular/router';

/**
 * Las ventas (servicio de pagos): el listado con las cifras y el detalle de un pedido (por `id`),
 * donde se reembolsa. No se crean ni se borran: los pedidos los hace la web.
 */
export const SALES_ROUTES: Routes = [
  {
    path: '',
    title: 'Ventas',
    loadComponent: () => import('./pages/sales-list/sales-list.component').then((m) => m.SalesListComponent),
  },
  {
    path: ':id',
    title: 'Venta',
    data: { crumb: 'Venta' },
    loadComponent: () => import('./pages/sale-detail/sale-detail.component').then((m) => m.SaleDetailComponent),
  },
];
