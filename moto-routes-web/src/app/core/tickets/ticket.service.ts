import { Injectable, inject } from '@angular/core';

import { ApiService, TICKETS_URL } from '../api/api.service';
import { HolderInput, Ticket } from '../checkout/checkout.models';

export type TicketsWhen = 'upcoming' | 'past';

/**
 * Las llamadas de mis entradas, sin estado (/payments/tickets). Las usan MyTicketsStore y
 * TicketQrStore. Responde { data }: aquí se desenvuelve.
 */
@Injectable({ providedIn: 'root' })
export class TicketService {
  private readonly api = inject(ApiService);

  /** Las que compré y las que están a mi nombre: próximas (de la más cercana) o pasadas */
  async mine(when: TicketsWhen, signal?: AbortSignal): Promise<Ticket[]> {
    return (await this.api.get<{ data: Ticket[] }>(`${TICKETS_URL}/mine`, { when, limit: 50 }, { signal })).data;
  }

  /** Una entrada con su QR (qrToken, si es valid) */
  async find(ticketId: string, signal?: AbortSignal): Promise<Ticket> {
    return (await this.api.get<{ data: Ticket }>(`${TICKETS_URL}/${ticketId}`, {}, { signal })).data;
  }

  /** Cambia el titular (hasta 24 h antes): sube su qrVersion y el QR anterior deja de valer */
  async changeHolder(ticketId: string, holder: HolderInput): Promise<Ticket> {
    return (await this.api.patch<{ data: Ticket }>(`${TICKETS_URL}/${ticketId}/holder`, holder)).data;
  }
}
