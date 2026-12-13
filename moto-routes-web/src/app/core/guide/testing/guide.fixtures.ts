import { Attendee, AttendeeList, CheckInResult } from '../guide.models';

export function attendee(overrides: Partial<Attendee> = {}): Attendee {
  return {
    ticketId: 'tkt-1',
    code: 'RTL-TKT-261209-AB12C',
    state: 'valid',
    fullName: 'Marta Ruiz',
    documentType: 'dni',
    documentLast4: '678Z',
    checkedInAt: null,
    checkInMethod: null,
    ...overrides,
  };
}

export function attendeeList(overrides: Partial<AttendeeList> = {}): AttendeeList {
  return {
    departureId: 'dep-1',
    experienceTitle: 'Pirineo en moto',
    departureSku: 'RTL-DEP-261108-7QX2M',
    startAt: '2026-12-13T07:00:00.000Z',
    endAt: '2026-12-13T15:00:00.000Z',
    attendees: [attendee(), attendee({ ticketId: 'tkt-2', code: 'RTL-TKT-261209-CD34E', fullName: 'Luis Pardo', documentType: 'nie', documentLast4: '567L' })],
    counters: { checkedIn: 0, valid: 2, sold: 2 },
    ...overrides,
  };
}

export function checkInResult(overrides: Partial<CheckInResult> = {}): CheckInResult {
  return {
    ticket: {
      _id: 'tkt-1',
      code: 'RTL-TKT-261209-AB12C',
      state: 'checked_in',
      checkedInAt: '2026-12-13T06:30:00.000Z',
      checkInMethod: 'qr',
      holder: { fullName: 'Marta Ruiz', documentType: 'dni', documentLast4: '678Z' },
    },
    experience: { title: 'Pirineo en moto', departureId: 'dep-1', startAt: '2026-12-13T07:00:00.000Z', endAt: '2026-12-13T15:00:00.000Z' },
    counters: { checkedIn: 1, valid: 1, sold: 2 },
    ...overrides,
  };
}
