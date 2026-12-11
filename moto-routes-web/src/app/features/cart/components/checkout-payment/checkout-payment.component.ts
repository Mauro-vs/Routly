import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';
import type { StripeElements } from '@stripe/stripe-js';

import { CheckoutPhase } from '../../../../core/checkout/checkout.store';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../../shared/ui/skeleton/skeleton.component';
import { PaymentFormComponent } from '../payment-form/payment-form.component';

// Las fases en las que se ve el formulario de pago
const PAYING: readonly CheckoutPhase[] = ['ready', 'paying', 'failed'];

/**
 * El pago de un pedido según su fase (UI): el Payment Element con "Pagar", el banco confirmando,
 * caducado, cancelado o devuelto. Lo usan el paso "Pago" del carrito y el detalle de una compra
 * ("Reanudar pago"). Todo llega por input desde el CheckoutStore de la página, y avisa con pay,
 * cancel y checkAgain.
 */
@Component({
  selector: 'app-checkout-payment',
  imports: [RouterLink, IconComponent, SkeletonComponent, PaymentFormComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkout-payment.component.html',
  styleUrl: './checkout-payment.component.css',
})
export class CheckoutPaymentComponent {
  readonly phase = input.required<CheckoutPhase>();
  readonly error = input<string | null>(null);
  readonly clientSecret = input<string | null>(null);
  /** Euros, para el botón "Pagar 240 €" */
  readonly amount = input(0);
  readonly canCancel = input(false);
  readonly cancelling = input(false);
  readonly pay = output<StripeElements>();
  readonly cancel = output<void>();
  readonly checkAgain = output<void>();

  protected readonly showForm = computed(() => PAYING.includes(this.phase()) && this.clientSecret() !== null);
}
