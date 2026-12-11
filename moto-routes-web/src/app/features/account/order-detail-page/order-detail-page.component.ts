import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { OrderItem } from '../../../core/checkout/checkout.models';
import { CheckoutStore } from '../../../core/checkout/checkout.store';
import { maskDocument } from '../../../core/identity/identity';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatCents, formatShortDate, formatTime, formatWeekdayDate, plural } from '../../../shared/utils/shop-format';
import { CheckoutPaymentComponent } from '../../cart/components/checkout-payment/checkout-payment.component';
import { ORDER_STATE, PAYMENT_STATE, TICKET_STATE } from '../order-labels';

/**
 * /mi-cuenta/compras/:orderId: el detalle de una compra (líneas, pago y entradas con su titular) y,
 * si sigue pendiente, "Reanudar pago" con el Payment Element y la cuenta atrás. Es también la vuelta
 * del banco (return_url de 3D Secure): Stripe añade ?payment_intent=&redirect_status=, se confirma
 * solo (CheckoutStore.resume) y se limpian de la URL.
 */
@Component({
  selector: 'app-order-detail-page',
  imports: [RouterLink, CheckoutPaymentComponent, ConfirmDialogComponent, IconComponent, SkeletonComponent],
  providers: [CheckoutStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './order-detail-page.component.html',
  styleUrl: './order-detail-page.component.css',
})
export class OrderDetailPageComponent {
  protected readonly store = inject(CheckoutStore);
  private readonly router = inject(Router);
  private readonly confirm = viewChild.required(ConfirmDialogComponent);

  /** De la URL (withComponentInputBinding) */
  readonly orderId = input.required<string>();
  readonly payment_intent = input<string>();
  readonly redirect_status = input<string>();

  protected readonly states = ORDER_STATE;
  protected readonly paymentStates = PAYMENT_STATE;
  protected readonly ticketStates = TICKET_STATE;
  protected readonly price = formatCents;
  protected readonly date = formatShortDate;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly mask = maskDocument;
  protected readonly seats = (count: number) => plural(count, 'plaza', 'plazas');

  /** Se está pagando (o se puede): el bloque de pago */
  protected readonly paying = computed(() => this.store.order()?.state === 'pending');
  /** Lo que queda para pagar, en palabras */
  protected readonly left = computed(() => {
    const seconds = this.store.secondsLeft();
    return seconds > 59 ? `${Math.floor(seconds / 60)} min` : `${seconds} s`;
  });
  /** Las entradas de cada línea, en el orden del pedido */
  protected readonly ticketsOf = (item: OrderItem) => (this.store.order()?.tickets ?? []).filter((ticket) => ticket.orderItemId === item._id);

  constructor() {
    effect(() => {
      const orderId = this.orderId();
      untracked(() => {
        const params = { payment_intent: this.payment_intent(), redirect_status: this.redirect_status() };
        void this.store.resume(orderId, params);
        if (params.payment_intent) void this.router.navigate(['/mi-cuenta/compras', orderId], { replaceUrl: true });
      });
    });
  }

  protected async cancel(): Promise<void> {
    if (await this.confirm().open()) await this.store.cancel();
  }
}
