import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Departure } from '../../../../core/models/departure.model';
import { TICKET_STATES } from '../../../../core/models/sale.model';
import { MonogramComponent } from '../../../../shared/components/monogram/monogram.component';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { Attendee } from '../../services/dashboard-insights.service';
import { Block } from '../../services/dashboard-insights.store';
import { SeatMeterComponent } from '../seat-meter/seat-meter.component';

/** Los que caben junto a la tarjeta de la salida; el resto se cuenta. */
const VISIBLE = 6;

/**
 * Quién viene a la próxima salida. La lista no se pide sola, sino con el botón: lleva nombres de
 * clientes y el servicio de pagos deja registrado cada vez que alguien la mira.
 */
@Component({
  selector: 'app-dashboard-attendees',
  imports: [RouterLink, MonogramComponent, SeatMeterComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-attendees.component.html',
  styleUrls: ['../dashboard-sheet.css', './dashboard-attendees.component.css'],
})
export class DashboardAttendeesComponent {
  readonly departure = input.required<Departure>();
  /** null hasta que se pide. */
  readonly attendees = input.required<Block<readonly Attendee[]> | null>();
  readonly request = output<void>();

  protected readonly states = TICKET_STATES;
  protected readonly sold = computed(() => this.departure().seatsBooked ?? 0);
  protected readonly visible = computed(() => (this.attendees()?.data ?? []).slice(0, VISIBLE));
  protected readonly more = computed(() => Math.max(0, (this.attendees()?.data?.length ?? 0) - VISIBLE));
}
