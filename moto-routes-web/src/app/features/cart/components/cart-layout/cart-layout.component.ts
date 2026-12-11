import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { formatPrice } from '../../../../shared/utils/shop-format';

/**
 * La estructura de la pantalla del carrito (UI): las líneas a la izquierda (proyectadas con
 * <ng-content>) y, a la derecha, el resumen fijo al bajar: plazas, total, "Continuar" y "Vaciar
 * carrito". En el móvil, el resumen va debajo de las líneas.
 *
 * No inyecta nada: los datos llegan por input, y "Continuar" y "Vaciar" avisan con checkout y clear.
 */
@Component({
  selector: 'app-cart-layout',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './cart-layout.component.html',
  styleUrl: './cart-layout.component.css',
})
export class CartLayoutComponent {
  readonly totalItems = input.required<number>();
  readonly total = input.required<number>();
  /** Todas las líneas se pueden comprar */
  readonly canCheckout = input.required<boolean>();
  readonly hasWarnings = input(false);
  readonly clearing = input(false);
  /** Ocupado (vaciando...): el botón, desactivado */
  readonly checkingOut = input(false);
  readonly checkout = output<void>();
  readonly clear = output<void>();

  protected readonly price = formatPrice;
}
