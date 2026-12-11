import { ChangeDetectionStrategy, Component, ElementRef, input, output, signal, viewChild } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';

import { AttendeeForm, attendeeForm, holderInput } from '../../../core/cart/attendees.store';
import { HolderInput, Ticket } from '../../../core/checkout/checkout.models';
import { DOCUMENT_LABELS, DOCUMENT_TYPES } from '../../../core/identity/identity';

/**
 * "Cambiar titular" (UI): un <dialog> con "Soy yo" (si mi perfil lo permite) o los datos de otra
 * persona, validados como en el carrito. Avisa con save; quien lo usa lo cierra (close()) al ir bien.
 */
@Component({
  selector: 'app-change-holder-dialog',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './change-holder-dialog.component.html',
  styleUrl: './change-holder-dialog.component.css',
})
export class ChangeHolderDialogComponent {
  readonly canBuy = input(false);
  /** Guardando */
  readonly busy = input(false);
  /** El motivo si la API no lo ha aceptado */
  readonly error = input<string | null>(null);
  readonly save = output<{ ticketId: string; holder: HolderInput }>();
  readonly closed = output<void>();

  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');
  protected readonly ticket = signal<Ticket | null>(null);
  protected readonly form = signal<AttendeeForm>(attendeeForm(false));
  protected readonly submitted = signal(false);
  protected readonly types = DOCUMENT_TYPES;
  protected readonly labels = DOCUMENT_LABELS;

  open(ticket: Ticket): void {
    this.ticket.set(ticket);
    this.form.set(attendeeForm(false));
    this.submitted.set(false);
    this.dialog().nativeElement.showModal();
  }

  close(): void {
    this.dialog().nativeElement.close();
  }

  protected problem(key: 'fullName' | 'email' | 'document'): string | null {
    const form = this.form();
    return this.submitted() || form.touched ? ((form.errors?.[key] as string | undefined) ?? null) : null;
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.submitted.set(true);
    const form = this.form();
    form.markAllAsTouched();
    const ticket = this.ticket();
    if (form.invalid || !ticket) return;
    this.save.emit({ ticketId: ticket._id, holder: holderInput(form) });
  }
}
