import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopDeparture } from '../../../../core/api/shop.models';
import { formatPrice, formatShortDate } from '../../../../shared/utils/shop-format';

/**
 * En el móvil, abajo y siempre a la vista: el precio y lo que toca hacer ahora. Sin salida elegida,
 * ir a elegirla; con ella, añadirla al carrito; y ya añadida, ver el carrito.
 */
@Component({
  selector: 'app-booking-bar',
  imports: [RouterLink],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './booking-bar.component.html',
  styleUrl: './booking-bar.component.css',
})
export class BookingBarComponent {
  readonly selected = input<ShopDeparture | null>(null);
  readonly quantity = input(1);
  readonly priceFrom = input<number | null>(null);
  readonly adding = input(false);
  readonly added = input<boolean | null>(null);
  readonly choose = output<void>();
  readonly add = output<void>();

  protected readonly price = formatPrice;
  protected readonly shortDate = formatShortDate;
}
