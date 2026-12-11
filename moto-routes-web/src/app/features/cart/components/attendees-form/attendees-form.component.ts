import { ChangeDetectionStrategy, Component, input, output } from '@angular/core';
import { ReactiveFormsModule } from '@angular/forms';
import { RouterLink } from '@angular/router';

import { AttendeeForm, AttendeeGroup } from '../../../../core/cart/attendees.store';
import { DOCUMENT_LABELS, DOCUMENT_TYPES } from '../../../../core/identity/identity';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { formatTime, formatWeekdayDate } from '../../../../shared/utils/shop-format';

export interface UseProfileChange {
  departureId: string;
  index: number;
  on: boolean;
}

/**
 * El paso "Asistentes" (UI): un formulario por plaza, agrupado por salida. "Soy yo" enseña mis datos
 * (nombre legal, correo y el documento enmascarado); si mi perfil no deja comprar a mi nombre, el
 * aviso con el enlace a Mi cuenta (y de vuelta aquí con ?volver=). Los formularios los crea
 * AttendeesStore: aquí solo se pintan y se avisa de "Soy yo", "Volver" y "Ir al pago".
 */
@Component({
  selector: 'app-attendees-form',
  imports: [ReactiveFormsModule, RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './attendees-form.component.html',
  styleUrl: './attendees-form.component.css',
})
export class AttendeesFormComponent {
  readonly groups = input.required<AttendeeGroup[]>();
  readonly canBuy = input(false);
  /** Mis datos para "Soy yo" */
  readonly myName = input('');
  readonly myEmail = input('');
  readonly myDocument = input('');
  /** Faltan estas cosas para comprar a mi nombre (nombres en español) */
  readonly missingToBuy = input<string[]>([]);
  /** Se intentó seguir: errores de todos los campos */
  readonly submitted = input(false);
  /** Creando el pedido */
  readonly busy = input(false);
  readonly useProfileChange = output<UseProfileChange>();
  readonly back = output<void>();
  readonly next = output<void>();

  protected readonly documentTypes = DOCUMENT_TYPES;
  protected readonly documentLabels = DOCUMENT_LABELS;
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  /** A dónde vuelve Mi cuenta tras completar el perfil */
  protected readonly volver = '/carrito?paso=asistentes';

  /** El error de un campo, si se debe enseñar ya */
  protected problem(seat: AttendeeForm, key: 'fullName' | 'email' | 'document'): string | null {
    const shown = this.submitted() || seat.touched;
    return shown ? ((seat.errors?.[key] as string | undefined) ?? null) : null;
  }

  protected toggle(departureId: string, index: number, event: Event): void {
    this.useProfileChange.emit({ departureId, index, on: (event.target as HTMLInputElement).checked });
  }

  protected submit(event: Event): void {
    event.preventDefault();
    this.next.emit();
  }
}
