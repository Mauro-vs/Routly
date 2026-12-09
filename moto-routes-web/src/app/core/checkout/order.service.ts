import { Injectable, inject } from '@angular/core';

import { ApiService, ORDERS_URL } from '../api/api.service';
import { Order } from './checkout.models';

/**
 * Las llamadas de los pedidos (/api/orders), sin estado. Las usan CartStore (crear) y CheckoutStore
 * (leer y cancelar). La API responde { data }: aquí se desenvuelve. Los errores, tal cual.
 */
@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly api = inject(ApiService);

  /**
   * El pedido con lo que hay en el carrito. expectedTotal: el total que ha visto el rider (si la
   * API calcula otro, 409 CART_TOTAL_CHANGED). idempotencyKey: una por intención (CartStore), así
   * un reintento tras un fallo de red no crea dos pedidos.
   */
  async create(expectedTotal: number, idempotencyKey: string): Promise<Order> {
    const headers = { 'Idempotency-Key': idempotencyKey };
    return (await this.api.post<{ data: Order }>(ORDERS_URL, { expectedTotal }, { headers })).data;
  }

  async find(orderId: string, signal?: AbortSignal): Promise<Order> {
    return (await this.api.get<{ data: Order }>(`${ORDERS_URL}/${orderId}`, {}, { signal })).data;
  }

  /** Mis últimos pedidos */
  async mine(signal?: AbortSignal): Promise<Order[]> {
    return (await this.api.get<{ data: Order[] }>(`${ORDERS_URL}/mine`, {}, { signal })).data;
  }

  /** Cancela un pedido sin pagar: sus plazas vuelven a la salida */
  async cancel(orderId: string): Promise<Order> {
    return (await this.api.patch<{ data: Order }>(`${ORDERS_URL}/${orderId}/cancel`, {})).data;
  }
}
