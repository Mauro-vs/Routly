import { ChangeDetectionStrategy, Component, inject, viewChild } from '@angular/core';
import { RouterLink } from '@angular/router';

import { HolderInput, Ticket } from '../../../core/checkout/checkout.models';
import { maskDocument } from '../../../core/identity/identity';
import { ProfileStore } from '../../../core/profile/profile.store';
import { MyTicketsStore, canChangeHolder } from '../../../core/tickets/my-tickets.store';
import { TicketsWhen } from '../../../core/tickets/ticket.service';
import { DatePlateComponent } from '../../../shared/ui/date-plate/date-plate.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { PhotoComponent } from '../../../shared/ui/photo/photo.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';
import { ChangeHolderDialogComponent } from '../change-holder-dialog/change-holder-dialog.component';
import { TICKET_STATE } from '../order-labels';

/**
 * Mi cuenta → Entradas: las que compré y las que están a mi nombre, próximas o pasadas. Cada una con
 * su titular, "Ver QR" (si es válida) y "Cambiar titular" (quien la compró, hasta 24 h antes; si no,
 * desactivado y con el motivo).
 */
@Component({
  selector: 'app-tickets-page',
  imports: [RouterLink, ChangeHolderDialogComponent, DatePlateComponent, IconComponent, PhotoComponent, SkeletonComponent],
  providers: [MyTicketsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './tickets-page.component.html',
  styleUrls: ['../account-section.css', './tickets-page.component.css'],
})
export class TicketsPageComponent {
  protected readonly store = inject(MyTicketsStore);
  protected readonly profile = inject(ProfileStore);
  private readonly dialog = viewChild.required(ChangeHolderDialogComponent);

  protected readonly states = TICKET_STATE;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly mask = maskDocument;
  protected readonly tabs: { id: TicketsWhen; label: string }[] = [
    { id: 'upcoming', label: 'Próximas' },
    { id: 'past', label: 'Pasadas' },
  ];

  constructor() {
    void this.store.load('upcoming');
    void this.profile.load();
  }

  /** Por qué no se puede cambiar el titular (null si se puede) */
  protected whyNot(ticket: Ticket): string | null {
    if (canChangeHolder(ticket)) return null;
    if (!ticket.boughtByMe) return 'Solo quien la compró puede cambiar el titular.';
    if (!['pending_payment', 'valid'].includes(ticket.state)) return 'Esta entrada ya no se puede cambiar.';
    return 'El titular se puede cambiar hasta 24 horas antes de la salida.';
  }

  protected change(ticket: Ticket): void {
    this.store.clearChangeError();
    this.dialog().open(ticket);
  }

  protected async save({ ticketId, holder }: { ticketId: string; holder: HolderInput }): Promise<void> {
    if (await this.store.changeHolder(ticketId, holder)) this.dialog().close();
  }
}
