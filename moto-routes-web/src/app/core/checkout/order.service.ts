import { Injectable, inject } from '@angular/core';

import { ApiService, ORDERS_URL, PAYMENTS_URL } from '../api/api.service';
import { Order } from './checkout.models';
import { PaymentsOrder, toOrder } from './payments.adapter';

/**
 * Las llamadas de los pedidos, sin estado: el servicio de pagos (/payments). Las usan CartStore
 * (crear) y CheckoutStore (leer y cancelar). Responde { data }: aquí se desenvuelve y se pasa a lo
 * que pinta la web (payments.adapter.ts). Los errores, tal cual.
 */
@Injectable({ providedIn: 'root' })
export class OrderService {
  private readonly api = inject(ApiService);

  /**
   * El pedido con lo que hay en el carrito (POST /payments/checkout). expectedTotal: el total que ha
   * visto el rider (si es otro, 409 CART_TOTAL_CHANGED). idempotencyKey: una por intención
   * (CartStore), así un reintento tras un fallo de red no crea dos pedidos.
   */
  async create(expectedTotal: number, idempotencyKey: string): Promise<Order> {
    const headers = { 'Idempotency-Key': idempotencyKey };
    return toOrder((await this.api.post<{ data: PaymentsOrder }>(`${PAYMENTS_URL}/checkout`, { expectedTotal }, { headers })).data);
  }

  async find(orderId: string, signal?: AbortSignal): Promise<Order> {
    return toOrder((await this.api.get<{ data: PaymentsOrder }>(`${ORDERS_URL}/${orderId}`, {}, { signal })).data);
  }

  /** Mis últimos pedidos */
  async mine(signal?: AbortSignal): Promise<Order[]> {
    return (await this.api.get<{ data: PaymentsOrder[] }>(`${ORDERS_URL}/mine`, {}, { signal })).data.map(toOrder);
  }

  /** Cancela un pedido sin pagar: sus plazas vuelven a la salida */
  async cancel(orderId: string): Promise<Order> {
    return toOrder((await this.api.patch<{ data: PaymentsOrder }>(`${ORDERS_URL}/${orderId}/cancel`, {})).data);
  }
}
