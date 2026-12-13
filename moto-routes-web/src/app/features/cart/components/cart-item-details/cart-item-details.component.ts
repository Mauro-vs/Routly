import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CART_LIMITS, CartItem } from '../../../../core/cart/cart.models';
import { DatePlateComponent } from '../../../../shared/ui/date-plate/date-plate.component';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { formatPrice, formatTime, formatWeekdayDate, plural } from '../../../../shared/utils/shop-format';
import { DEPARTURE_PARAM } from '../../../experience/experience.store';

/**
 * Una línea del carrito (UI): la foto y el título de la experiencia, la fecha de la salida, el
 * precio por persona, las plazas (− y +), el subtotal y "Quitar". Según su estado, un aviso: el
 * precio ha cambiado, no quedan tantas plazas o la salida ya no se puede reservar (atenuada).
 *
 * No inyecta nada: recibe la línea y avisa con quantityChange y remove. La página se lo pasa al store.
 */
@Component({
  selector: 'app-cart-item-details',
  imports: [RouterLink, DatePlateComponent, IconComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cart-item-details.component.html',
  styleUrl: './cart-item-details.component.css',
})
export class CartItemDetailsComponent {
  readonly item = input.required<CartItem>();
  /** Esta línea se está cambiando: los botones, desactivados */
  readonly pending = input(false);
  readonly quantityChange = output<number>();
  readonly remove = output<void>();

  protected readonly price = formatPrice;
  protected readonly weekdayDate = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly plural = plural;

  /** El enlace a la experiencia, con esta salida ya elegida (?salida=) */
  protected readonly departureQuery = computed(() => {
    const departure = this.item().departure;
    return departure ? { [DEPARTURE_PARAM]: departure.slug } : {};
  });
  protected readonly unavailable = computed(() => this.item().status === 'unavailable');
  /** Hasta dónde deja subir el +: las plazas libres y el tope del carrito */
  protected readonly max = computed(() => Math.min(this.item().stock, CART_LIMITS.quantityMax));
  protected readonly canLess = computed(() => !this.pending() && !this.unavailable() && this.item().quantity > 1);
  protected readonly canMore = computed(() => !this.pending() && !this.unavailable() && this.item().quantity < this.max());

  protected change(by: number): void {
    this.quantityChange.emit(this.item().quantity + by);
  }
}
