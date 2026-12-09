import { ChangeDetectionStrategy, Component, computed, inject, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { BOOKING_UNAVAILABLE, BookingService } from '../../../core/booking/booking.service';
import { CartStore } from '../../../core/cart/cart.store';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { plural } from '../../../shared/utils/shop-format';
import { CartItemDetailsComponent } from '../components/cart-item-details/cart-item-details.component';
import { CartLayoutComponent } from '../components/cart-layout/cart-layout.component';

/**
 * /carrito (solo con sesión: authGuard). Es la única pieza del carrito que habla con el store: los
 * componentes de UI (cart-layout y cart-item-details) solo pintan y avisan, y la página pasa sus
 * avisos al CartStore. Al entrar vuelve a pedir el carrito, así el precio y las plazas son los de ahora.
 * "Finalizar reserva" crea el pedido (CartStore.checkout) y lleva a pagarlo en /reserva/:orderId.
 */
@Component({
  selector: 'app-cart-page',
  imports: [RouterLink, CartLayoutComponent, CartItemDetailsComponent, ConfirmDialogComponent, IconComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cart-page.component.html',
  styleUrl: './cart-page.component.css',
})
export class CartPageComponent {
  protected readonly store = inject(CartStore);
  protected readonly booking = inject(BookingService);
  protected readonly checkoutReason = BOOKING_UNAVAILABLE;
  private readonly router = inject(Router);
  private readonly confirm = viewChild.required(ConfirmDialogComponent);

  /** Lo que sale debajo del título: cuántas salidas y plazas hay */
  protected readonly subtitle = computed(() => {
    const items = this.store.items().length;
    return `${plural(items, 'salida', 'salidas')} · ${plural(this.store.totalItems(), 'plaza', 'plazas')}`;
  });

  constructor() {
    void this.store.load();
  }

  protected async checkout(): Promise<void> {
    const order = await this.store.checkout();
    if (order) await this.router.navigate(['/reserva', order._id]);
  }

  protected async clear(): Promise<void> {
    if (await this.confirm().open()) await this.store.clear();
  }
}
