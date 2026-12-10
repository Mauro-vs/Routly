import { Injectable, inject } from '@angular/core';

import { ApiService, ORDERS_URL } from '../api/api.service';
import { MyBooking } from '../checkout/checkout.models';
import { PaymentsOrder, toMyBookings } from '../checkout/payments.adapter';

/*
 * Las reservas del rider. Una reserva nace con su pedido ("Finalizar reserva" en el carrito:
 * CartStore.checkout) y se confirma al pagarlo (CheckoutStore). Aquí solo se leen: "Mis reservas"
 * en Mi cuenta, sacadas de mis compras del servicio de pagos (hasta "Mis entradas", fase 8).
 */

/** Se mantiene por si algo lo enseña: ya no sale, porque las reservas existen */
export const BOOKING_UNAVAILABLE = 'Las reservas no están disponibles ahora mismo.';

// Las últimas compras que se miran (el máximo de una página de /payments/orders/mine)
const MINE_LIMIT = 50;

@Injectable({ providedIn: 'root' })
export class BookingService {
  private readonly api = inject(ApiService);

  /** Si se puede reservar ya: activa "Finalizar reserva" en el carrito */
  readonly available = true;

  /** Mis reservas, de la salida más próxima a la más lejana */
  async mine(signal?: AbortSignal): Promise<MyBooking[]> {
    const { data } = await this.api.get<{ data: PaymentsOrder[] }>(`${ORDERS_URL}/mine`, { limit: MINE_LIMIT }, { signal });
    return toMyBookings(data);
  }
}
