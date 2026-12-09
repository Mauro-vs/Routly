import { ChangeDetectionStrategy, Component, computed, effect, inject, input, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { CheckoutPhase, CheckoutStore } from '../../../core/checkout/checkout.store';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { OrderSummaryComponent } from '../components/order-summary/order-summary.component';
import { PaymentFormComponent } from '../components/payment-form/payment-form.component';

// Las fases en las que se ve el formulario de pago y corre la cuenta atrás
const PAYING: readonly CheckoutPhase[] = ['ready', 'paying', 'failed'];

/**
 * /reserva/:orderId (solo con sesión: authGuard): pagar un pedido. Es la única pieza que habla con
 * el CheckoutStore (uno por página, en sus providers): el resumen y el formulario solo pintan y
 * avisan. Al volver del banco (3D Secure), Stripe añade ?payment_intent=&redirect_status=: se
 * confirma solo y se limpian de la URL.
 */
@Component({
  selector: 'app-checkout-page',
  imports: [RouterLink, OrderSummaryComponent, PaymentFormComponent, ConfirmDialogComponent, IconComponent, SkeletonComponent],
  providers: [CheckoutStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './checkout-page.component.html',
  styleUrl: './checkout-page.component.css',
})
export class CheckoutPageComponent {
  protected readonly store = inject(CheckoutStore);
  private readonly router = inject(Router);
  private readonly confirm = viewChild.required(ConfirmDialogComponent);

  /** De la URL (withComponentInputBinding) */
  readonly orderId = input.required<string>();
  readonly payment_intent = input<string>();
  readonly redirect_status = input<string>();

  protected readonly showForm = computed(() => PAYING.includes(this.store.phase()) && this.store.clientSecret() !== null);
  protected readonly bookingCodes = computed(() => (this.store.order()?.bookings ?? []).map((booking) => booking.code).join(', '));

  constructor() {
    effect(() => {
      const orderId = this.orderId();
      untracked(() => {
        const params = { payment_intent: this.payment_intent(), redirect_status: this.redirect_status() };
        void this.store.resume(orderId, params);
        if (params.payment_intent) void this.router.navigate(['/reserva', orderId], { replaceUrl: true });
      });
    });
  }

  protected async cancel(): Promise<void> {
    if (await this.confirm().open()) await this.store.cancel();
  }
}
