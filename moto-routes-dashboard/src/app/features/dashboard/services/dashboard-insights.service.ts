import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { Experience } from '../../../core/models/experience.model';
import { ListPage } from '../../../core/models/list-query.model';
import { Review } from '../../../core/models/review.model';
import { Sale, SalesStats, TicketState } from '../../../core/models/sale.model';
import { ApiService } from '../../../core/services/api.service';

/** Un asistente de una salida, de /payments/host/departures/:id/attendees (lo que enseña el panel). */
export interface Attendee {
  ticketId: string;
  fullName: string | null;
  state: TicketState;
}

/** Días AAAA-MM-DD (de Madrid), los dos incluidos. */
export interface DayRange {
  from: string;
  to: string;
}

const PAYMENTS = environment.paymentsUrl;

/**
 * Lo que el Dashboard pide además de las rutas y las salidas: ventas, opiniones y experiencias. Son
 * los endpoints que ya usan sus secciones; se llaman desde aquí porque una feature no importa de otra.
 */
@Injectable({ providedIn: 'root' })
export class DashboardInsightsService {
  private readonly api = inject(ApiService);

  async salesStats(range: DayRange): Promise<SalesStats> {
    return (await this.api.get<{ data: SalesStats }>(`${PAYMENTS}/admin/orders/stats`, { params: { ...range } })).data;
  }

  async recentOrders(limit: number): Promise<Sale[]> {
    return (await this.api.get<{ data: Sale[] }>(`${PAYMENTS}/admin/orders`, { params: { page: 1, limit } })).data;
  }

  /** Las últimas opiniones y cuántas hay en total. */
  recentReviews(limit: number): Promise<ListPage<Review>> {
    return firstValueFrom(this.api.getList<Review>('/reviews', { sort: '-createdAt', page: 1, limit }));
  }

  /** Con su nota (rating) y su foto (coverImage). */
  experiences(): Promise<Experience[]> {
    return this.api.get<Experience[]>('/experiences');
  }

  /** Quién viene a una salida. Pagos deja registrado quién lo mira: se pide solo cuando hace falta. */
  async attendees(departureId: string): Promise<Attendee[]> {
    const path = `${PAYMENTS}/host/departures/${departureId}/attendees`;
    return (await this.api.get<{ data: { attendees: Attendee[] } }>(path)).data.attendees;
  }
}
