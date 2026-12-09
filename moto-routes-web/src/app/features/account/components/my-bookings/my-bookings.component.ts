import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { MyBookingsStatus } from '../../../../core/booking/my-bookings.store';
import { BookingState, MyBooking } from '../../../../core/checkout/checkout.models';
import { SkeletonComponent } from '../../../../shared/ui/skeleton/skeleton.component';
import { formatPrice, formatTime, formatWeekdayDate, plural } from '../../../../shared/utils/shop-format';

const STATE_LABELS: Record<BookingState, string> = {
  pending_payment: 'Pendiente de pago',
  confirmed: 'Confirmada',
  completed: 'Hecha',
  expired: 'Caducada',
  cancelled: 'Cancelada',
};

/**
 * "Mis reservas" (UI): código, experiencia, fecha, plazas, total y estado de cada una. No inyecta
 * nada: la lista llega por input y "Reintentar" avisa con retry.
 */
@Component({
  selector: 'app-my-bookings',
  imports: [RouterLink, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './my-bookings.component.html',
  styleUrl: './my-bookings.component.css',
})
export class MyBookingsComponent {
  readonly bookings = input.required<MyBooking[]>();
  readonly status = input.required<MyBookingsStatus>();
  readonly error = input<string | null>(null);
  readonly retry = output<void>();

  protected readonly label = (state: BookingState) => STATE_LABELS[state];
  protected readonly price = formatPrice;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly seats = (count: number) => plural(count, 'plaza', 'plazas');
}
