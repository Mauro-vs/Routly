import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { HostDeparturesStore } from '../../../core/guide/host-departures.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';

/** /guia/salidas: mis salidas que no han terminado (el admin, todas), con vendidas y entradas */
@Component({
  selector: 'app-departures-page',
  imports: [RouterLink, IconComponent, SkeletonComponent],
  providers: [HostDeparturesStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './departures-page.component.html',
  styleUrls: ['../guide.css', './departures-page.component.css'],
})
export class DeparturesPageComponent {
  protected readonly store = inject(HostDeparturesStore);
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;

  constructor() {
    void this.store.load();
  }
}
