import { DOCUMENT } from '@angular/common';
import { ChangeDetectionStrategy, Component, DestroyRef, InjectionToken, effect, inject, input, signal, untracked } from '@angular/core';
import { RouterLink } from '@angular/router';

import { maskDocument } from '../../../core/identity/identity';
import { TicketQrStore } from '../../../core/tickets/ticket-qr.store';
import { BrandMarkComponent } from '../../../shared/ui/brand-mark/brand-mark.component';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';

/** Pinta un QR como imagen (data URL). Un token para poder cambiarlo en los specs */
export const QR_RENDERER = new InjectionToken<(text: string) => Promise<string>>('QR_RENDERER', {
  providedIn: 'root',
  // La librería, solo al abrir esta página
  factory: () => async (text: string) => (await import('qrcode')).toDataURL(text, { errorCorrectionLevel: 'M', margin: 2, width: 360 }),
});

/**
 * /mi-cuenta/entradas/:ticketId/qr: el QR de una entrada a pantalla completa, para enseñárselo al
 * guía. El QR va en una tarjeta blanca (también en el tema oscuro: los lectores lo prefieren) sobre
 * el verde de la marca, con el código debajo por si
 * no se puede escanear, y la pantalla encendida mientras está abierta (Wake Lock, si el navegador
 * lo tiene; al volver a la pestaña se pide otra vez).
 */
@Component({
  selector: 'app-ticket-qr-page',
  imports: [RouterLink, BrandMarkComponent, IconComponent],
  providers: [TicketQrStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './ticket-qr-page.component.html',
  styleUrl: './ticket-qr-page.component.css',
})
export class TicketQrPageComponent {
  protected readonly store = inject(TicketQrStore);
  private readonly render = inject(QR_RENDERER);
  private readonly document = inject(DOCUMENT);

  /** De la URL (withComponentInputBinding) */
  readonly ticketId = input.required<string>();

  protected readonly image = signal<string | null>(null);
  protected readonly awake = signal(false);
  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly mask = maskDocument;
  private lock: { release(): Promise<void> } | null = null;

  constructor() {
    effect(() => {
      const ticketId = this.ticketId();
      untracked(() => void this.store.load(ticketId));
    });
    effect(() => {
      const token = this.store.ticket()?.qrToken;
      untracked(() => void this.draw(token ?? null));
    });

    const onVisible = () => {
      if (this.document.visibilityState === 'visible') void this.keepAwake();
    };
    this.document.addEventListener('visibilitychange', onVisible);
    void this.keepAwake();
    inject(DestroyRef).onDestroy(() => {
      this.document.removeEventListener('visibilitychange', onVisible);
      void this.lock?.release().catch(() => undefined);
      this.lock = null;
    });
  }

  private async draw(token: string | null): Promise<void> {
    this.image.set(token ? await this.render(token) : null);
  }

  // La pantalla no se apaga mientras se enseña el QR (el navegador lo suelta al ocultar la pestaña)
  private async keepAwake(): Promise<void> {
    const wakeLock = (this.document.defaultView?.navigator as Navigator & { wakeLock?: { request(type: 'screen'): Promise<{ release(): Promise<void> }> } })
      ?.wakeLock;
    if (!wakeLock) return;
    try {
      this.lock = await wakeLock.request('screen');
      this.awake.set(true);
    } catch {
      this.awake.set(false);
    }
  }
}
