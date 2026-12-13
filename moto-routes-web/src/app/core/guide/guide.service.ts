import { Injectable, inject } from '@angular/core';

import { ApiService, CHECK_INS_URL, HOST_URL } from '../api/api.service';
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
