import { Injectable, inject } from '@angular/core';

import { ApiService, ORDERS_URL, PAYMENTS_URL } from '../api/api.service';
import { CheckoutHolders, Order } from './checkout.models';

/** Una página de mis compras, con el total (cabecera X-Total-Count) */
export interface OrdersPage {
  data: Order[];
}

/**
 * Las llamadas de los pedidos, sin estado: el servicio de pagos (/payments). Las usan CartStore
 * (crear), CheckoutStore (leer y cancelar) y MyOrdersStore (mis compras). Responde { data }: aquí se
 * desenvuelve. Los errores, tal cual.
 */
@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly api = inject(ApiService);

  /**
   * El pedido con lo que hay en el carrito (POST /payments/checkout) y un titular por plaza.
   * expectedTotal: el total que ha visto el rider (si es otro, 409 CART_TOTAL_CHANGED).
   * idempotencyKey: una por intención (CartStore), así un reintento no crea dos pedidos.
   */
  async create(expectedTotal: number, holders: CheckoutHolders[], idempotencyKey: string): Promise<Order> {
    const headers = { 'Idempotency-Key': idempotencyKey };
    return (await this.api.post<{ data: Order }>(`${PAYMENTS_URL}/checkout`, { expectedTotal, holders }, { headers })).data;
  }

  async find(orderId: string, signal?: AbortSignal): Promise<Order> {
    return (await this.api.get<{ data: Order }>(`${ORDERS_URL}/${orderId}`, {}, { signal })).data;
  }

  /** Mis compras, de la más reciente a la más antigua (sin sus entradas: están en el detalle) */
  async mine(page = 1, signal?: AbortSignal): Promise<Order[]> {
    return (await this.api.get<{ data: Order[] }>(`${ORDERS_URL}/mine`, { page, limit: 50 }, { signal })).data;
  }

  /** Cancela un pedido sin pagar: sus plazas vuelven a la salida */
  async cancel(orderId: string): Promise<Order> {
    return (await this.api.patch<{ data: Order }>(`${ORDERS_URL}/${orderId}/cancel`, {})).data;
  }
}
