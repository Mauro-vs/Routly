import { ChangeDetectionStrategy, Component, computed, input, model, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopDeparture } from '../../../../core/api/shop.models';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { formatPrice, formatShortDate, plural } from '../../../../shared/utils/shop-format';
import { DeparturePickerComponent } from '../departure-picker/departure-picker.component';

/**
 * La taquilla del detalle: el precio, las salidas, cuántas plazas, el total y "Añadir al carrito".
 * Solo enseña y avisa de lo que se pulsa: qué salida está elegida y el carrito son de la página.
 */
@Component({
  selector: 'app-booking-card',
  imports: [RouterLink, IconComponent, DeparturePickerComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './booking-card.component.html',
  styleUrl: './booking-card.component.css',
})
export class BookingCardComponent {
  readonly departures = input.required<ShopDeparture[]>();
  readonly selected = input<ShopDeparture | null>(null);
  readonly priceFrom = input<number | null>(null);
  readonly hostName = input<string | null>(null);
  /** Hasta cuántas plazas se pueden añadir de la salida elegida */
  readonly maxQuantity = input(0);
  readonly quantity = model(1);
  readonly adding = input(false);
  /** Lo que ha pasado al añadir: añadida, el motivo en `error`, o nada */
  readonly added = input<boolean | null>(null);
  readonly error = input<string | null>(null);
  readonly select = output<string>();
  readonly add = output<void>();

  protected readonly options = computed(() => Array.from({ length: this.maxQuantity() }, (_, index) => index + 1));
  protected readonly price = formatPrice;
  protected readonly shortDate = formatShortDate;
  protected readonly plural = plural;
}
