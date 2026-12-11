import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

import { errorCode } from '../api/api-error';

const MESSAGES: Record<string, string> = {
  TICKET_NOT_FOUND: 'No encontramos esa entrada.',
  HOLDER_CHANGE_CLOSED: 'El titular solo se puede cambiar hasta 24 horas antes de la salida.',
  TICKET_NOT_VALID: 'Esta entrada ya no se puede cambiar.',
  TICKET_CHANGED: 'La entrada ha cambiado mientras tanto. Vuelve a intentarlo.',
  DUPLICATE_HOLDER: 'Ese documento ya tiene una entrada en esta salida.',
  INVALID_DOCUMENT: 'El documento no es válido. Revisa el número y la letra.',
  PROFILE_INCOMPLETE: 'A tu perfil le faltan datos para ponerte como titular: nombre, apellidos y documento.',
  HOLDER_DOCUMENT_REQUIRED: 'Esta salida pide el documento del titular.',
  PII_UNAVAILABLE: 'Ahora mismo no podemos guardar los datos del titular. Vuelve a intentarlo más tarde.',
  // El guía
  QR_INVALID: 'Este QR no es una entrada de Routly.',
  QR_SUPERSEDED: 'Este QR ya no vale: la entrada cambió de titular. Pide el QR nuevo.',
  ALREADY_CHECKED_IN: 'Esta entrada ya ha entrado.',
  CHECKIN_OUT_OF_WINDOW: 'El check-in se abre 2 horas antes de la salida y se cierra al terminar.',
  CHECKIN_UNDO_EXPIRED: 'Ya han pasado los 10 minutos para deshacerlo.',
  NOT_CHECKED_IN: 'Esta entrada no había entrado.',
  DEPARTURE_NOT_FOUND: 'No encontramos esa salida entre las tuyas.',
};

/** El mensaje de un code de entradas o check-in, en español (null si no es uno de estos) */
export function ticketCodeMessage(code: string | null | undefined): string | null {
  return code ? (MESSAGES[code] ?? null) : null;
}

/** Por qué no se ha podido leer o cambiar una entrada (o hacer un check-in), en español */
export function ticketErrorMessage(error: unknown): string {
  if (error instanceof TimeoutError) return 'Está tardando demasiado en responder. Vuelve a intentarlo.';
  if (!(error instanceof HttpErrorResponse)) return 'Algo ha fallado. Vuelve a intentarlo.';
  const message = ticketCodeMessage(errorCode(error));
  if (message) return message;
  switch (error.status) {
    case 0:
      return 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.';
    case 400:
      return 'Revisa los datos: alguno no tiene el formato correcto.';
    case 401:
      return 'Tu sesión ha terminado. Entra otra vez.';
    case 403:
      return 'Esta salida no es tuya.';
    case 404:
      return MESSAGES['TICKET_NOT_FOUND'];
    case 429:
      return 'Demasiados intentos. Espera un momento y vuelve a probar.';
    default:
      return 'Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos.';
  }
}
