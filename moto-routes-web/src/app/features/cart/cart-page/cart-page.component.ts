import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';
import type { StripeElements } from '@stripe/stripe-js';

import { AttendeesStore } from '../../../core/cart/attendees.store';
import { CartStore } from '../../../core/cart/cart.store';
import { CART_CHANGED_CODES } from '../../../core/checkout/checkout-errors';
import { CheckoutStore } from '../../../core/checkout/checkout.store';
import { maskDocument } from '../../../core/identity/identity';
import { COMPLETENESS_LABELS } from '../../../core/profile/profile.models';
import { ProfileStore } from '../../../core/profile/profile.store';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { plural } from '../../../shared/utils/shop-format';
import { AttendeesFormComponent, UseProfileChange } from '../components/attendees-form/attendees-form.component';
import { CartItemDetailsComponent } from '../components/cart-item-details/cart-item-details.component';
import { CartLayoutComponent } from '../components/cart-layout/cart-layout.component';
import { CartStep, CheckoutStepsComponent } from '../components/checkout-steps/checkout-steps.component';
import { CheckoutPaymentComponent } from '../components/checkout-payment/checkout-payment.component';
import { OrderSummaryComponent } from '../components/order-summary/order-summary.component';

const STEPS: readonly CartStep[] = ['carrito', 'asistentes', 'pago'];

/**
 * /carrito (solo con sesión: authGuard), en tres pasos sin salir de la página. La URL manda
 * (?paso=carrito|asistentes|pago, y &pedido=<id> en el pago), así recargar o volver atrás en el
 * navegador deja donde estabas:
 *
 *   1. carrito     las líneas (CartStore). "Continuar"
 *   2. asistentes  un titular por plaza (AttendeesStore, con "Soy yo" de ProfileStore). "Ir al pago"
 *                  crea el pedido (CartStore.checkout): aparta las plazas y vacía el carrito
 *   3. pago        el Payment Element con la cuenta atrás (CheckoutStore). Pagado, a
 *                  /mi-cuenta/compras/:orderId. Con el pedido creado no se vuelve atrás: solo
 *                  "Cancelar pedido" (las plazas vuelven y el carrito queda vacío)
 *
 * Es la única pieza que habla con los stores: los componentes de cada paso solo pintan y avisan.
 */
@Component({
  selector: 'app-cart-page',
  imports: [
    RouterLink,
    AttendeesFormComponent,
    CartLayoutComponent,
    CartItemDetailsComponent,
    CheckoutPaymentComponent,
    CheckoutStepsComponent,
    ConfirmDialogComponent,
    IconComponent,
    OrderSummaryComponent,
    SkeletonComponent,
  ],
  providers: [AttendeesStore, CheckoutStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cart-page.component.html',
  styleUrl: './cart-page.component.css',
})
export class CartPageComponent {
  protected readonly store = inject(CartStore);
  protected readonly attendees = inject(AttendeesStore);
  protected readonly checkout = inject(CheckoutStore);
  protected readonly profile = inject(ProfileStore);
  private readonly router = inject(Router);
  private readonly clearDialog = viewChild.required<ConfirmDialogComponent>('clearDialog');
  private readonly cancelDialog = viewChild.required<ConfirmDialogComponent>('cancelDialog');

  /** De la URL (withComponentInputBinding) */
  readonly paso = input<string>();
  readonly pedido = input<string>();

  protected readonly step = computed<CartStep>(() => (STEPS as readonly string[]).includes(this.paso() ?? '') ? (this.paso() as CartStep) : 'carrito');
  /** Un aviso que se queda al cambiar de paso (el pedido cancelado) */
  protected readonly notice = signal<string | null>(null);

  protected readonly subtitle = computed(() => {
    const items = this.store.items().length;
    return `${plural(items, 'salida', 'salidas')} · ${plural(this.store.totalItems(), 'plaza', 'plazas')}`;
  });
  protected readonly myDocument = computed(() => {
    const document = this.profile.profile()?.document;
    return document ? maskDocument(document.type, document.last4) : '';
  });
  protected readonly missingToBuy = computed(() => (this.profile.completeness()?.missingToBuy ?? []).map((field) => COMPLETENESS_LABELS[field] ?? field));

  constructor() {
    void this.store.load();

    // Cada paso, lo suyo. Lo que lee el effect es solo la URL: el resto, untracked
    effect(() => {
      const step = this.step();
      const orderId = this.pedido();
      untracked(() => void this.enter(step, orderId));
    });

    // El carrito cambia (cargado, una plaza más): las plazas de asistentes se ajustan
    effect(() => {
      const items = this.store.items().filter((item) => item.status === 'ok' || item.status === 'price_changed');
      untracked(() => {
        if (items.length) this.attendees.sync(items);
      });
    });

    // Mi perfil llega (o cambia): "Soy yo" donde se pueda
    effect(() => {
      this.profile.canBuy();
      untracked(() => this.attendees.applyProfile());
    });

    // Pagado: al detalle de la compra, con sus entradas
    effect(() => {
      const order = this.checkout.order();
      if (this.checkout.phase() === 'paid' && order) untracked(() => void this.router.navigate(['/mi-cuenta/compras', order._id]));
    });
  }

  protected go(step: CartStep): Promise<boolean> {
    return this.router.navigate(['/carrito'], { queryParams: { paso: step === 'carrito' ? null : step } });
  }

  protected async toAttendees(): Promise<void> {
    this.notice.set(null);
    await this.go('asistentes');
  }

  protected toggleProfile(change: UseProfileChange): void {
    this.attendees.setUseProfile(change.departureId, change.index, change.on);
  }

  /** "Ir al pago": el pedido, con un titular por plaza */
  protected async toPayment(): Promise<void> {
    if (!this.attendees.submit()) return;
    const order = await this.store.checkout(this.attendees.holders());
    if (order) {
      await this.router.navigate(['/carrito'], { queryParams: { paso: 'pago', pedido: order._id } });
      return;
    }
    // El carrito ha cambiado: a revisarlo (el error sigue a la vista)
    if (CART_CHANGED_CODES.includes(this.store.errorCode() ?? '')) await this.go('carrito');
  }

  protected pay(elements: StripeElements): Promise<void> {
    return this.checkout.pay(elements);
  }

  protected async clear(): Promise<void> {
    if (await this.clearDialog().open()) await this.store.clear();
  }

  protected async cancelOrder(): Promise<void> {
    if (!(await this.cancelDialog().open())) return;
    if (await this.checkout.cancel()) {
      this.attendees.reset();
      this.notice.set('Has cancelado el pedido: las plazas han vuelto a la salida y tu carrito está vacío. Vuelve a añadir las salidas que quieras.');
      await this.go('carrito');
      await this.store.load();
    }
  }

  private async enter(step: CartStep, orderId: string | undefined): Promise<void> {
    if (step === 'asistentes') {
      await this.profile.load();
      return;
    }
    if (step === 'pago') {
      // Sin pedido no hay pago: se crea en "Asistentes"
      if (!orderId) {
        await this.router.navigate(['/carrito'], { queryParams: { paso: 'asistentes' }, replaceUrl: true });
        return;
      }
      await this.checkout.start(orderId);
    }
  }
}
