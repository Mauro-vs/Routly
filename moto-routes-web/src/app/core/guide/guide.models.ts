import { ShopImage } from '../api/shop.models';
import { DocumentType, TicketState } from '../checkout/checkout.models';

/*
 * Lo del guía (anfitrión o admin), como lo manda el servicio de pagos: sus salidas
 * (/payments/host/departures), los asistentes de una (/payments/host/departures/:id/attendees) y el
 * check-in (/payments/check-ins).
 */

/** Una salida mía que no ha terminado: vendidas, dentro y sin pagar */
export interface HostDeparture {
  departureId: string;
  experienceId: string;
  hostUserId: string;
  experienceTitle: string | null;
  coverImage?: Pick<ShopImage, 'url' | 'alt'> | null;
  departureSku: string | null;
  startAt: string;
  endAt: string;
  sold: number;
  checkedIn: number;
  pendingPayment: number;
}

export type CheckInMethod = 'qr' | 'code';

export interface Attendee {
  ticketId: string;
  code: string;
  state: TicketState;
  fullName: string | null;
  documentType: DocumentType | null;
  documentLast4: string | null;
  checkedInAt: string | null;
  checkInMethod: CheckInMethod | null;
}

/** checkedIn: ya dentro; valid: aún por entrar; sold: todas las vendidas */
export interface CheckInCounters {
  checkedIn: number;
  valid: number;
  sold: number;
}

export interface AttendeeList {
  departureId: string;
  experienceTitle: string | null;
  departureSku: string | null;
  startAt: string | null;
  endAt: string | null;
  attendees: Attendee[];
  counters: CheckInCounters;
}

/** Lo que se manda: el QR escaneado o el código tecleado */
export type CheckInInput = { token: string } | { ticketCode: string };

export interface CheckInResult {
  ticket: {
    _id: string;
    code: string;
    state: string;
    checkedInAt: string;
    checkInMethod: CheckInMethod;
    holder: { fullName: string | null; documentType: DocumentType | null; documentLast4: string | null } | null;
  };
  experience: { title: string | null; departureId: string; startAt: string; endAt: string };
  counters: CheckInCounters;
}

export interface UndoResult {
  ticket: { _id: string; code: string; state: string };
  counters: CheckInCounters;
}
