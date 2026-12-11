import { AbstractControl, ValidationErrors, ValidatorFn } from '@angular/forms';

import { DocumentType } from '../checkout/checkout.models';

/*
 * El mismo algoritmo que moto-routes-api/src/utils/identity.js (y su copia en pagos): DNI y NIE con
 * su letra de control y pasaporte de 6 a 9 letras o cifras. Aquí es SOLO una ayuda para avisar
 * antes de mandar: quien decide es el servidor.
 */
export const DOCUMENT_TYPES: readonly DocumentType[] = ['dni', 'nie', 'passport'];

export const DOCUMENT_LABELS: Readonly<Record<DocumentType, string>> = { dni: 'DNI', nie: 'NIE', passport: 'Pasaporte' };

const CONTROL_LETTERS = 'TRWAGMYFPDXBNJZSQVHLCKE';
const DNI = /^(\d{8})([A-Z])$/;
const NIE = /^([XYZ])(\d{7})([A-Z])$/;
const PASSPORT = /^[A-Z0-9]{6,9}$/;

/** "12.345.678-z " → "12345678Z" */
export function normalizeDocument(value: string | null | undefined): string {
  return String(value ?? '').toUpperCase().replace(/[\s.\-]/g, '');
}

const controlLetter = (digits: string): string => CONTROL_LETTERS[Number(digits) % 23];

/** Por qué no vale un documento, en español; null si vale */
export function documentProblem(type: DocumentType, raw: string): string | null {
  const number = normalizeDocument(raw);
  if (!number) return 'Escribe el número del documento.';
  if (type === 'dni') {
    const match = DNI.exec(number);
    if (!match) return 'El DNI son 8 cifras y una letra.';
    return controlLetter(match[1]) === match[2] ? null : 'La letra del DNI no corresponde al número.';
  }
  if (type === 'nie') {
    const match = NIE.exec(number);
    if (!match) return 'El NIE es X, Y o Z, 7 cifras y una letra.';
    return controlLetter(`${'XYZ'.indexOf(match[1])}${match[2]}`) === match[3] ? null : 'La letra del NIE no corresponde al número.';
  }
  return PASSPORT.test(number) ? null : 'El pasaporte son de 6 a 9 letras o cifras.';
}

/** "DNI •••• 678Z" (o "DNI" si ya no hay últimos: borrado a los 30 días) */
export function maskDocument(type: DocumentType | null | undefined, last4: string | null | undefined): string {
  if (!type) return '';
  return last4 ? `${DOCUMENT_LABELS[type]} •••• ${last4}` : DOCUMENT_LABELS[type];
}

/**
 * Validador del número para un FormGroup con documentType y documentNumber: { document: 'motivo' }
 * en el grupo. Con required: false, el número vacío vale (sin documento).
 */
export function documentValidator({ required = true } = {}): ValidatorFn {
  return (group: AbstractControl): ValidationErrors | null => {
    const type = group.get('documentType')?.value as DocumentType | null;
    const number = String(group.get('documentNumber')?.value ?? '');
    if (!required && !number.trim()) return null;
    if (!type) return { document: 'Elige el tipo de documento.' };
    const problem = documentProblem(type, number);
    return problem ? { document: problem } : null;
  };
}
