import { Injectable, inject } from '@angular/core';

import { ApiService, ORDERS_URL } from '../api/api.service';
import { Order, PaymentIntentInfo } from './checkout.models';
import { PaymentsOrder, toOrder } from './payments.adapter';

/**
 * Las dos llamadas de pagar (/payments/orders/:id/intent y /confirm), sin estado. Las usa
 * CheckoutStore. El importe nunca sale de la web: el servicio de pagos lo toma del pedido.
 */
@Injectable({ providedIn: 'root' })
export class PaymentService {
  private readonly api = inject(ApiService);

  /** El PaymentIntent del pedido (siempre el mismo: recargar la página no crea otro cobro) */
  async intent(orderId: string): Promise<PaymentIntentInfo> {
    return (await this.api.post<{ data: PaymentIntentInfo }>(`${ORDERS_URL}/${orderId}/intent`, {})).data;
  }

  /**
   * Después de pagar en Stripe: pagos pregunta a Stripe y confirma el pedido. Devuelve el pedido:
   * state paid (200) o, si el banco aún lo procesa (202), pending con payment.state processing.
   */
  async confirm(orderId: string): Promise<Order> {
    return toOrder((await this.api.post<{ data: PaymentsOrder }>(`${ORDERS_URL}/${orderId}/confirm`, {})).data);
  }
}
