import { ChangeDetectionStrategy, Component, computed, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { CheckInStore } from '../../../core/guide/check-in.store';
import { maskDocument } from '../../../core/identity/identity';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';
import { TICKET_STATE } from '../../account/order-labels';
import { QrScannerComponent } from '../qr-scanner/qr-scanner.component';

/**
 * /guia/salidas/:departureId: el check-in de una salida. Arriba el contador grande (dentro / vendidas,
 * aria-live), el escáner, el código a mano y la tarjeta del último intento (con "Deshacer"); debajo,
 * la lista de asistentes con búsqueda y "Deshacer" en las filas que entraron hace menos de 10 minutos.
 * Todo lo lleva CheckInStore (refresco tras cada acción, al volver a la pestaña y cada 15 s).
 */
@Component({
  selector: 'app-check-in-page',
  imports: [RouterLink, IconComponent, QrScannerComponent, SkeletonComponent],
  providers: [CheckInStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './check-in-page.component.html',
  styleUrls: ['../guide.css', './check-in-page.component.css'],
})
export class CheckInPageComponent {
  protected readonly store = inject(CheckInStore);

  /** De la URL (withComponentInputBinding) */
  readonly departureId = input.required<string>();

  protected readonly code = signal('');
  protected readonly states = TICKET_STATE;
  protected readonly mask = maskDocument;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;

  /** Cuántos de los vendidos están dentro */
  protected readonly percent = computed(() => {
    const { sold, checkedIn } = this.store.counters();
    return sold > 0 ? (checkedIn / sold) * 100 : 0;
  });

  constructor() {
    effect(() => {
      const departureId = this.departureId();
      untracked(() => void this.store.load(departureId));
    });
  }

  protected async submitCode(event: Event): Promise<void> {
    event.preventDefault();
    if (await this.store.checkCode(this.code())) this.code.set('');
  }

  protected onCode(event: Event): void {
    this.code.set((event.target as HTMLInputElement).value);
  }

  protected onSearch(event: Event): void {
    this.store.setQuery((event.target as HTMLInputElement).value);
  }
}
