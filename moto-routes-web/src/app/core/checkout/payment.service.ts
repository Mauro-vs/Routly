import { Injectable, inject } from '@angular/core';

import { ApiService, PAYMENTS_URL } from '../api/api.service';
import { Order, PaymentIntentInfo } from './checkout.models';

/**
 * Las dos llamadas de pagar (/api/payments), sin estado. Las usa CheckoutStore. El importe nunca
 * sale de la web: la API lo toma del pedido.
 */
@Injectable({ providedIn: 'root' })
export class PaymentService {
  private readonly api = inject(ApiService);

  /** El PaymentIntent del pedido (siempre el mismo: recargar la página no crea otro cobro) */
  async intent(orderId: string): Promise<PaymentIntentInfo> {
    return (await this.api.post<{ data: PaymentIntentInfo }>(`${PAYMENTS_URL}/${orderId}/intent`, {})).data;
  }

  /**
   * Después de pagar en Stripe: la API pregunta a Stripe y confirma el pedido. Devuelve el pedido:
   * state paid (200) o, si el banco aún lo procesa (202), pending con payment.state processing.
   */
  async confirm(orderId: string): Promise<Order> {
    return (await this.api.post<{ data: Order }>(`${PAYMENTS_URL}/${orderId}/confirm`, {})).data;
  }
}
