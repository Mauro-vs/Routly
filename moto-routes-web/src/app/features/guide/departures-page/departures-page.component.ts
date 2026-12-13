import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { HostDeparture } from '../../../core/guide/guide.models';
import { HostDeparturesStore } from '../../../core/guide/host-departures.store';
import { DatePlateComponent } from '../../../shared/ui/date-plate/date-plate.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { countdown } from '../../../shared/utils/countdown';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';

/** /guia/salidas: mis salidas que no han terminado (el admin, todas), con vendidas y entradas */
@Component({
  selector: 'app-departures-page',
  imports: [RouterLink, DatePlateComponent, IconComponent, SkeletonComponent],
  providers: [HostDeparturesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './departures-page.component.html',
  styleUrls: ['../guide.css', './departures-page.component.css'],
})
export class DeparturesPageComponent {
  protected readonly store = inject(HostDeparturesStore);
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly countdown = (iso: string) => countdown(iso);
  /** Hoy o mañana: en lima, es la que toca */
  protected readonly isSoon = (iso: string) => !countdown(iso).startsWith('Faltan');
  /** Cuántos de los vendidos han entrado ya */
  protected readonly percent = ({ sold, checkedIn }: HostDeparture) => (sold > 0 ? (checkedIn / sold) * 100 : 0);

  constructor() {
    void this.store.load();
  }
}
