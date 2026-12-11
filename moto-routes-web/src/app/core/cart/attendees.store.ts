import { Injectable, computed, inject, signal } from '@angular/core';
import { AbstractControl, FormControl, FormGroup, ValidationErrors, Validators } from '@angular/forms';

import { CheckoutHolders, DocumentType, HolderInput } from '../checkout/checkout.models';
import { documentProblem, normalizeDocument } from '../identity/identity';
import { ProfileStore } from '../profile/profile.store';
import { CartItem } from './cart.models';

/** Lo mismo que pide el servidor para un nombre (letras, espacios, apóstrofos, puntos y guiones) */
const FULL_NAME = /^\p{L}[\p{L}\p{M}' .-]*$/u;

/** El formulario de una plaza: "Soy yo" o un asistente escrito a mano */
export type AttendeeForm = FormGroup<{
  useProfile: FormControl<boolean>;
  fullName: FormControl<string>;
  email: FormControl<string>;
  documentType: FormControl<DocumentType>;
  documentNumber: FormControl<string>;
}>;

/** Lo que se manda de un formulario de titular: "Soy yo" o sus datos, normalizados */
export function holderInput(seat: AttendeeForm): HolderInput {
  const value = seat.getRawValue();
  if (value.useProfile) return { useProfile: true };
  return {
    fullName: value.fullName.trim().replace(/\s+/g, ' '),
    email: value.email.trim().toLowerCase(),
    documentType: value.documentType,
    documentNumber: normalizeDocument(value.documentNumber),
  };
}

/** Las plazas de una salida del carrito, cada una con su formulario */
export interface AttendeeGroup {
  departureId: string;
  title: string;
  startAt: string | null;
  seats: AttendeeForm[];
}

// "Soy yo" no necesita nada más; a mano, nombre, correo y documento (siempre: hoy todas las
// experiencias lo piden). El motivo del documento va en { document } para enseñarlo tal cual
function attendeeValidator(group: AbstractControl): ValidationErrors | null {
  const value = (group as AttendeeForm).getRawValue();
  if (value.useProfile) return null;
  const errors: ValidationErrors = {};
  const name = value.fullName.trim();
  if (name.length < 2 || !FULL_NAME.test(name)) errors['fullName'] = 'Escribe su nombre y apellidos.';
  if (!value.email.trim() || Validators.email(new FormControl(value.email.trim()))) errors['email'] = 'Escribe un correo válido.';
  const problem = documentProblem(value.documentType, value.documentNumber);
  if (problem) errors['document'] = problem;
  return Object.keys(errors).length ? errors : null;
}

/** Un formulario de titular (también el de "Cambiar titular" en Mis entradas) */
export function attendeeForm(useProfile: boolean): AttendeeForm {
  return new FormGroup(
    {
      useProfile: new FormControl(useProfile, { nonNullable: true }),
      fullName: new FormControl('', { nonNullable: true }),
      email: new FormControl('', { nonNullable: true }),
      documentType: new FormControl<DocumentType>('dni', { nonNullable: true }),
      documentNumber: new FormControl('', { nonNullable: true }),
    },
    { validators: attendeeValidator },
  );
}

/**
 * El paso "Asistentes" del carrito: un formulario por plaza, agrupado por salida. Uno por página (en
 * los providers de /carrito): los datos escritos se conservan al ir y volver entre pasos.
 *
 * - "Soy yo" sale marcado en la primera plaza de cada salida (el comprador va a todas) si mi perfil
 *   permite comprar a mi nombre (ProfileStore.canBuy); si no, desmarcado y con el aviso.
 * - "Soy yo" una vez por salida: marcarlo en otra plaza lo quita de la anterior.
 * - La validación del documento es la misma que la del servidor, solo como ayuda.
 */
@Injectable()
export class AttendeesStore {
  private readonly profile = inject(ProfileStore);
  private readonly _groups = signal<AttendeeGroup[]>([]);
  // Para que los computed se enteren de lo que se escribe en los formularios
  private readonly _version = signal(0);
  private readonly _submitted = signal(false);

  readonly groups = this._groups.asReadonly();
  /** Se intentó seguir: ya se enseñan los errores de todos los campos */
  readonly submitted = this._submitted.asReadonly();
  readonly canBuy = this.profile.canBuy;
  readonly valid = computed(() => {
    this._version();
    return this._groups().every((group) => group.seats.every((seat) => seat.valid));
  });

  /**
   * Las plazas de las líneas del carrito que se pueden comprar. Conserva lo escrito en las salidas que
   * siguen (y en sus plazas, si no han bajado); las nuevas empiezan con "Soy yo" en la primera.
   */
  sync(items: CartItem[]): void {
    const previous = new Map(this._groups().map((group) => [group.departureId, group]));
    const canBuy = this.profile.canBuy();
    this._groups.set(
      items.map((item) => {
        const old = previous.get(item.departureId);
        const seats = Array.from({ length: item.quantity }, (_, index) => old?.seats[index] ?? attendeeForm(index === 0 && !old && canBuy));
        for (const seat of seats) this.watch(seat);
        return { departureId: item.departureId, title: item.experience?.title ?? 'Salida', startAt: item.departure?.startAt ?? null, seats };
      }),
    );
    this.touch();
  }

  /** Mi perfil ya permite comprar (o ya no): "Soy yo" en la primera plaza libre de cada salida, o fuera */
  applyProfile(): void {
    const canBuy = this.profile.canBuy();
    for (const group of this._groups()) {
      const mine = group.seats.find((seat) => seat.controls.useProfile.value);
      if (!canBuy && mine) mine.controls.useProfile.setValue(false);
      if (canBuy && !mine) {
        const empty = group.seats.find((seat) => !seat.controls.fullName.value && !seat.controls.documentNumber.value);
        empty?.controls.useProfile.setValue(true);
      }
    }
    this.touch();
  }

  /** Marca o quita "Soy yo" en una plaza (y lo quita de las demás plazas de esa salida) */
  setUseProfile(departureId: string, index: number, on: boolean): void {
    const group = this._groups().find((one) => one.departureId === departureId);
    if (!group) return;
    if (on && !this.profile.canBuy()) return;
    group.seats.forEach((seat, i) => seat.controls.useProfile.setValue(on ? i === index : i === index ? false : seat.controls.useProfile.value));
    this.touch();
  }

  /** Intenta seguir: enseña todos los errores. true si todo vale */
  submit(): boolean {
    this._submitted.set(true);
    for (const group of this._groups()) for (const seat of group.seats) seat.markAllAsTouched();
    this.touch();
    return this.valid();
  }

  /** Lo que se manda en el checkout: un titular por plaza, el documento normalizado */
  holders(): CheckoutHolders[] {
    return this._groups().map((group) => ({
      departureId: group.departureId,
      tickets: group.seats.map(holderInput),
    }));
  }

  /** Empieza de cero (tras crear el pedido o cancelarlo) */
  reset(): void {
    this._groups.set([]);
    this._submitted.set(false);
  }

  private readonly watched = new WeakSet<AttendeeForm>();
  private watch(seat: AttendeeForm): void {
    if (this.watched.has(seat)) return;
    this.watched.add(seat);
    seat.valueChanges.subscribe(() => this.touch());
  }

  private touch(): void {
    this._version.update((version) => version + 1);
  }
}
