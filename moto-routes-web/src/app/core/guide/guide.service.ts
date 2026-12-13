import { Injectable, inject } from '@angular/core';

import { ApiService, CHECK_INS_URL, DEPARTURES_URL, HOST_URL } from '../api/api.service';
import { AttendeeList, CheckInInput, CheckInResult, HostDeparture, UndoResult } from './guide.models';

/**
 * Las llamadas del guía, sin estado (/payments/host y /payments/check-ins). Las usan
 * HostDeparturesStore y CheckInStore. Responden { data }: aquí se desenvuelve.
 */
@Injectable({ providedIn: 'root' })
export class GuideService {
  private readonly api = inject(ApiService);

  async departures(signal?: AbortSignal): Promise<HostDeparture[]> {
    return (await this.api.get<{ data: HostDeparture[] }>(`${HOST_URL}/departures`, {}, { signal })).data;
  }

  /** Las plazas que tiene cada salida desde hoy, por su id. Las sabe la API: pagos solo sabe las vendidas */
  async capacities(signal?: AbortSignal): Promise<Record<string, number>> {
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    const params = { from: today.toISOString(), sort: 'startAt', limit: 100 };
    const departures = await this.api.get<{ _id: string; capacity: number }[]>(DEPARTURES_URL, params, { signal });
    return Object.fromEntries(departures.map(({ _id, capacity }) => [_id, capacity]));
  }

  async attendees(departureId: string, signal?: AbortSignal): Promise<AttendeeList> {
    return (await this.api.get<{ data: AttendeeList }>(`${HOST_URL}/departures/${departureId}/attendees`, {}, { signal })).data;
  }

  async checkIn(input: CheckInInput): Promise<CheckInResult> {
    return (await this.api.post<{ data: CheckInResult }>(CHECK_INS_URL, input)).data;
  }

  /** Deshace un check-in (en los 10 minutos siguientes) */
  async undo(ticketId: string): Promise<UndoResult> {
    return (await this.api.delete<{ data: UndoResult }>(`${CHECK_INS_URL}/${ticketId}`)).data;
  }
}
