import { HttpErrorResponse } from '@angular/common/http';
import { TimeoutError } from 'rxjs';

/*
 * Los fallos de una petición, como los ve la web pública. Es una versión corta del de el panel
 * (core/utils/api-error.mapper.ts): aquí no hay sesión ni formularios, así que no hacen falta los
 * mensajes de login, permisos o campos.
 */

export type ApiErrorType = 'network' | 'timeout' | 'notFound' | 'invalid' | 'server';

const MESSAGES: Record<ApiErrorType, string> = {
  network: 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.',
  timeout: 'Está tardando demasiado en responder. Vuelve a intentarlo.',
  notFound: 'No hemos encontrado lo que buscabas. Puede que ya no esté disponible.',
  invalid: 'Esa búsqueda no se puede hacer. Quita los filtros y vuelve a intentarlo.',
  server: 'Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos.',
};

export class ApiError extends Error {
  /** Código HTTP. Vale 0 cuando no hubo respuesta (network y timeout). */
  readonly status: number;
  readonly type: ApiErrorType;

  constructor(type: ApiErrorType, status: number) {
    super(MESSAGES[type]);
    this.name = 'ApiError';
    this.type = type;
    this.status = status;
  }

  get isNotFound(): boolean {
    return this.type === 'notFound';
  }
}

/** Convierte cualquier fallo de una petición en un ApiError. */
export function toApiError(error: unknown): ApiError {
  if (error instanceof ApiError) return error;
  if (error instanceof TimeoutError) return new ApiError('timeout', 0);
  if (!(error instanceof HttpErrorResponse)) return new ApiError('server', 0);
  if (error.status === 0) return new ApiError('network', 0);
  if (error.status === 404) return new ApiError('notFound', 404);
  if (error.status === 400) return new ApiError('invalid', 400);
  return new ApiError('server', error.status);
}

/** La IA no está configurada (503): la web esconde lo de IA sin alarmar. */
export function isAiUnavailable(error: unknown): boolean {
  return error instanceof HttpErrorResponse && error.status === 503;
}

/** Lo que rechaza una petición abortada (ApiService.get con su AbortSignal). */
export function abortError(): DOMException {
  return new DOMException('La petición se ha cancelado', 'AbortError');
}

/** Una petición abortada a propósito (llega otra, se sale de la página, el chat al parar): no es un error que enseñar. */
export function isAbortError(error: unknown): boolean {
  return error instanceof DOMException && error.name === 'AbortError';
}

/** El code que manda la API con el error (REVIEW_ALREADY_EXISTS, NOT_ENOUGH_SEATS...), si lo hay. */
export function errorCode(error: unknown): string | undefined {
  if (!(error instanceof HttpErrorResponse)) return undefined;
  const body: unknown = error.error;
  if (typeof body !== 'object' || body === null) return undefined;
  const code = (body as Record<string, unknown>)['code'];
  return typeof code === 'string' ? code : undefined;
}

/**
 * Un fallo tras el que no se sabe si la API llegó a hacer el cambio: sin conexión, tiempo de espera,
 * 5xx, o la misma Idempotency-Key todavía en curso. Al reintentar lo mismo se reutiliza la clave: si
 * la primera sí llegó, la API devuelve su respuesta guardada y no lo hace dos veces. Lo usan "Añadir
 * al carrito", "Finalizar reserva" y la confirmación del pago.
 */
export function mightHaveArrived(error: unknown): boolean {
  if (error instanceof TimeoutError) return true;
  if (!(error instanceof HttpErrorResponse)) return false;
  return error.status === 0 || error.status >= 500 || errorCode(error) === 'IDEMPOTENCY_IN_PROGRESS';
}
