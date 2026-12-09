import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';

import { formatPrice } from '../../../../shared/utils/shop-format';

/**
 * La estructura de la pantalla del carrito (UI): las líneas a la izquierda (proyectadas con
 * <ng-content>) y, a la derecha, el resumen fijo al bajar: plazas, total, "Finalizar reserva" y
 * "Vaciar carrito". En el móvil, el resumen va debajo de las líneas.
 *
 * No inyecta nada: los datos llegan por input, y "Finalizar reserva" y "Vaciar" avisan con
 * checkout y clear. "Finalizar reserva" depende de las reservas (checkoutAvailable): si no están
 * disponibles, sale desactivado con el motivo.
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
  /** Si ya existen las reservas (BookingService.available) y, si no, por qué */
  readonly checkoutAvailable = input(false);
  readonly checkoutReason = input('');
  readonly clearing = input(false);
  /** Creando el pedido: el botón, desactivado y diciendo que espere */
  readonly checkingOut = input(false);
  readonly checkout = output<void>();
  readonly clear = output<void>();

  protected readonly price = formatPrice;
}
