import { HttpErrorResponse } from '@angular/common/http';
import { DestroyRef, Injectable, computed, effect, inject, signal, untracked } from '@angular/core';
import { TimeoutError } from 'rxjs';

import { errorCode, isAbortError } from '../api/api-error';
import { AuthStore } from '../auth/auth.store';
import { MyProfile, ProfilePatch } from './profile.models';
import { ProfileService } from './profile.service';

export type ProfileStatus = 'idle' | 'loading' | 'ready' | 'error';

/** Por qué no se ha podido leer o guardar el perfil, en español */
export function profileErrorMessage(error: unknown): string {
  if (error instanceof TimeoutError) return 'Está tardando demasiado en responder. Vuelve a intentarlo.';
  if (!(error instanceof HttpErrorResponse)) return 'Algo ha fallado. Vuelve a intentarlo.';
  switch (errorCode(error)) {
    case 'INVALID_DOCUMENT':
      return 'El documento no es válido. Revisa el número y la letra.';
    case 'DOCUMENT_CONSENT_REQUIRED':
      return 'Para guardar tu documento tienes que aceptar que lo guardemos.';
    case 'PII_UNAVAILABLE':
      return 'Ahora mismo no podemos guardar tu documento. Vuelve a intentarlo más tarde.';
    case 'EMAIL_TAKEN':
    case 'DUPLICATE_KEY':
      return 'Ese correo ya lo usa otra cuenta.';
  }
  switch (error.status) {
    case 0:
      return 'No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo.';
    case 400:
      return 'Revisa los datos: alguno no tiene el formato correcto.';
    case 401:
      return 'Tu sesión ha terminado. Entra otra vez.';
    case 429:
      return 'Demasiados intentos. Espera unos minutos y vuelve a probar.';
    default:
      return 'Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos.';
  }
}

/** Los campos que la API dice que están mal (details), para marcarlos: "profile.phone" → mensaje */
export function fieldErrors(error: unknown): Record<string, string> {
  const details = error instanceof HttpErrorResponse ? (error.error as { details?: unknown } | null)?.details : null;
  if (!Array.isArray(details)) return {};
  return Object.fromEntries(
    details
      .filter((detail): detail is { field: string; message: string } => typeof detail?.field === 'string')
      .map((detail) => [detail.field, detail.message]),
  );
}

/**
 * Mi perfil, con signals. Es de toda la web (root): lo usan Mi cuenta (todas sus secciones) y el
 * paso "Asistentes" del carrito ("Soy yo" con mis datos y si puedo comprar a mi nombre). Sigue a la
 * sesión: al cambiar de cliente se olvida.
 *
 * Flujo: componente → ProfileStore → ProfileService → ApiService → /api/profile/me. Cada cambio
 * devuelve el perfil entero ya presentado (con su completitud) y aquí solo se sustituye.
 */
@Injectable({ providedIn: 'root' })
export class ProfileStore {
  private readonly service = inject(ProfileService);
  private readonly auth = inject(AuthStore);
  private controller: AbortController | null = null;

  private readonly _me = signal<MyProfile | null>(null);
  private readonly _status = signal<ProfileStatus>('idle');
  private readonly _error = signal<string | null>(null);
  private readonly _saving = signal(false);

  readonly me = this._me.asReadonly();
  readonly status = this._status.asReadonly();
  readonly error = this._error.asReadonly();
  readonly saving = this._saving.asReadonly();

  readonly profile = computed(() => this._me()?.profile ?? null);
  readonly completeness = computed(() => this._me()?.completeness ?? null);
  /** Puedo comprar a mi nombre ("Soy yo"): nombre legal y documento */
  readonly canBuy = computed(() => this._me()?.completeness.canBuy ?? false);
  /** "Marta Ruiz Gómez", el nombre legal (o el visible si aún no lo tiene) */
  readonly legalName = computed(() => {
    const me = this._me();
    const legal = [me?.profile?.firstName, me?.profile?.lastName].filter(Boolean).join(' ');
    return legal || me?.name || '';
  });

  constructor() {
    // El usuario de ahora: si no, el primer effect "cambiaría" de null a él y cancelaría la primera carga
    let current: string | null = untracked(() => this.auth.user()?.id ?? null);
    effect(() => {
      const userId = this.auth.user()?.id ?? null;
      if (userId === current) return;
      current = userId;
      untracked(() => this.reset());
    });
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  /** Lo lee de la API. Si ya está y no se fuerza, no vuelve a pedirlo */
  async load({ force = false } = {}): Promise<void> {
    if (!force && this._status() === 'ready') return;
    this.controller?.abort();
    const controller = new AbortController();
    this.controller = controller;
    this._status.set('loading');
    this._error.set(null);
    try {
      const me = await this.service.me(controller.signal);
      if (controller.signal.aborted) return;
      this._me.set(me);
      this._status.set('ready');
    } catch (error) {
      if (controller.signal.aborted || isAbortError(error)) return;
      this._error.set(profileErrorMessage(error));
      this._status.set('error');
    }
  }

  /**
   * Guarda un cambio. Devuelve null si ha ido bien; si no, el error tal cual (para marcar campos con
   * fieldErrors) y el motivo en español queda en error().
   */
  async save(patch: ProfilePatch): Promise<unknown | null> {
    this._saving.set(true);
    this._error.set(null);
    try {
      const me = await this.service.update(patch);
      this.controller?.abort();
      this._me.set(me);
      this._status.set('ready');
      return null;
    } catch (error) {
      this._error.set(profileErrorMessage(error));
      return error;
    } finally {
      this._saving.set(false);
    }
  }

  /** Descarga mis datos (JSON) como archivo */
  async download(): Promise<boolean> {
    this._error.set(null);
    try {
      const blob = await this.service.exportMine();
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `routly-mis-datos-${new Date().toISOString().slice(0, 10)}.json`;
      link.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
      return true;
    } catch (error) {
      this._error.set(profileErrorMessage(error));
      return false;
    }
  }

  reset(): void {
    this.controller?.abort();
    this.controller = null;
    this._me.set(null);
    this._status.set('idle');
    this._error.set(null);
  }
}
