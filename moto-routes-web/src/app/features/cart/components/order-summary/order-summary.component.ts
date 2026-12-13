import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { Order } from '../../../../core/checkout/checkout.models';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { formatCents, formatTime, formatWeekdayDate, plural } from '../../../../shared/utils/shop-format';

/**
 * El resumen del pedido (UI): qué se reserva, el total y, mientras las plazas están apartadas, la
 * cuenta atrás. No inyecta nada: todo llega por input.
 */
@Component({
  selector: 'app-order-summary',
  imports: [IconComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './order-summary.component.html',
  styleUrl: './order-summary.component.css',
})
export class OrderSummaryComponent {
  readonly order = input.required<Order>();
  readonly secondsLeft = input(0);
  /** Si se enseña la cuenta atrás (solo mientras se puede pagar) */
  readonly counting = input(false);

  /** "14:32" */
  protected readonly clock = computed(() => {
    const seconds = this.secondsLeft();
    return `${Math.floor(seconds / 60)}:${String(seconds % 60).padStart(2, '0')}`;
  });
  /** Último par de minutos: en otro color */
  protected readonly urgent = computed(() => this.secondsLeft() < 120);

  protected readonly price = formatCents;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly seats = (count: number) => plural(count, 'plaza', 'plazas');
}
