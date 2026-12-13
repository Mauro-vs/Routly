import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Departure } from '../../../../core/models/departure.model';
import { shortDate } from '../../dashboard-format';
import { SeatMeterComponent } from '../seat-meter/seat-meter.component';

/** Cómo se van llenando las próximas salidas: una barra por salida. */
@Component({
  selector: 'app-dashboard-occupancy',
  imports: [RouterLink, SeatMeterComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-occupancy.component.html',
  styleUrls: ['../dashboard-card.css', './dashboard-occupancy.component.css'],
})
export class DashboardOccupancyComponent {
  readonly departures = input.required<readonly Departure[]>();

  protected readonly date = shortDate;
}
