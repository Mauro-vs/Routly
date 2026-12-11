import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

import { errorCode } from '../api/api-error';

/** Los codes que hacen que el carrito haya que volver a leerlo antes de seguir */
export const CART_CHANGED_CODES: readonly string[] = ['CART_EMPTY', 'CART_NOT_READY', 'CART_TOTAL_CHANGED', 'NOT_ENOUGH_SEATS', 'HOLDERS_MISMATCH'];

/** Los codes de los asistentes: se arreglan en el paso "Asistentes" */
export const HOLDER_CODES: readonly string[] = ['PROFILE_INCOMPLETE', 'PROFILE_EMPTY', 'INVALID_DOCUMENT', 'DUPLICATE_HOLDER', 'HOLDER_DOCUMENT_REQUIRED'];

const MESSAGES: Record<string, string> = {
  // Al crear el pedido desde el carrito
  CART_EMPTY: 'Tu carrito está vacío.',
  CART_NOT_READY: 'Alguna salida del carrito ya no se puede reservar. Revísalo antes de seguir.',
  CART_TOTAL_CHANGED: 'El total del carrito ha cambiado. Revisa los precios antes de pagar.',
  NOT_ENOUGH_SEATS: 'Alguien se ha llevado las últimas plazas de una salida. Revisa el carrito.',
  OWN_EXPERIENCE: 'No puedes reservar tus propias experiencias.',
  BOOKING_ALREADY_EXISTS: 'Ya tienes una reserva en una de estas salidas.',
  IDEMPOTENCY_IN_PROGRESS: 'Todavía estamos preparando tu pedido. Espera un momento.',
  // Los titulares (asistentes)
  PROFILE_INCOMPLETE: 'A tu perfil le faltan datos para comprar a tu nombre: nombre, apellidos y documento.',
  PROFILE_EMPTY: 'A tu perfil le faltan datos para comprar a tu nombre: nombre, apellidos y documento.',
  INVALID_DOCUMENT: 'Algún documento no es válido. Revisa el número y la letra.',
  DUPLICATE_HOLDER: 'Ese documento ya tiene una entrada en esa salida. Cada asistente necesita el suyo.',
  HOLDERS_MISMATCH: 'El número de asistentes no coincide con las plazas. Revisa el carrito.',
  HOLDER_DOCUMENT_REQUIRED: 'Esta salida pide el documento de cada asistente.',
  PII_UNAVAILABLE: 'Ahora mismo no podemos guardar los datos de los asistentes. Vuelve a intentarlo más tarde.',
  // El pedido
  ORDER_NOT_FOUND: 'No encontramos ese pedido.',
  ORDER_NOT_PENDING: 'Este pedido ya no está pendiente de pago.',
  ORDER_EXPIRED: 'Se acabó el tiempo: las plazas han vuelto a la salida.',
  // El pago
  PAYMENT_FAILED: 'El banco ha rechazado el pago. Prueba con otra tarjeta.',
  PAYMENT_CANCELLED: 'El pago se ha cancelado.',
  PAYMENT_NOT_STARTED: 'El pago aún no había empezado. Vuelve a intentarlo.',
  PAYMENT_NOT_COMPLETED: 'El pago no se ha completado. Vuelve a intentarlo.',
  PAYMENT_MISMATCH: 'El pago no corresponde a este pedido. Escríbenos si se te ha cobrado.',
  PAYMENT_REFUNDED: 'Las plazas se liberaron antes de que llegara el pago: te hemos devuelto el dinero.',
  PAYMENT_PROVIDER_ERROR: 'La pasarela de pago no responde. Vuelve a intentarlo en un momento.',
  PAYMENTS_UNAVAILABLE: 'Los pagos no están disponibles ahora mismo. Vuelve a intentarlo más tarde.',
};

/** El mensaje de un code, sin error HTTP (cuando la pantalla llega sola a ese estado) */
export function checkoutCodeMessage(code: string): string {
  return MESSAGES[code] ?? 'Algo ha fallado. Vuelve a intentarlo.';
}

/** Por qué no se ha podido reservar o pagar, en español (como cartErrorMessage). */
export function checkoutErrorMessage(error: unknown): string {
  if (error instanceof TimeoutError) return 'Está tardando demasiado en responder. Vuelve a intentarlo.';
  if (!(error instanceof HttpErrorResponse)) return 'Algo ha fallado. Vuelve a intentarlo.';

  const code = errorCode(error);
  if (code && MESSAGES[code]) return MESSAGES[code];

  switch (error.status) {
    case 0:
      return 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.';
    case 401:
      return 'Tu sesión ha terminado. Entra otra vez para seguir con la reserva.';
    case 403:
      return 'Tu cuenta no puede hacer reservas.';
    case 404:
      return MESSAGES['ORDER_NOT_FOUND'];
    case 429:
      return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
    default:
      return 'Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos.';
  }
}
