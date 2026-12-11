import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ticket } from '../checkout/testing/checkout.fixtures';
import { MyTicketsStore, canChangeHolder } from './my-tickets.store';
import { TicketService } from './ticket.service';

const NOW = new Date('2026-12-10T07:00:00.000Z').getTime();

describe('MyTicketsStore', () => {
  let store: MyTicketsStore;
  let service: jasmine.SpyObj<TicketService>;

  beforeEach(() => {
    service = jasmine.createSpyObj<TicketService>('TicketService', ['mine', 'changeHolder']);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), MyTicketsStore, { provide: TicketService, useValue: service }],
    });
    store = TestBed.inject(MyTicketsStore);
  });

  it('carga las próximas o las pasadas', async () => {
    service.mine.and.resolveTo([ticket()]);
    await store.load('past');
    expect(service.mine).toHaveBeenCalledWith('past', jasmine.any(AbortSignal));
    expect([store.when(), store.status(), store.tickets().length]).toEqual(['past', 'ready', 1]);
  });

  it('cambiar el titular: la entrada nueva (con su QR) sustituye a la vieja; si falla, el motivo', async () => {
    service.mine.and.resolveTo([ticket()]);
    await store.load();
    service.changeHolder.and.resolveTo(ticket({ qrVersion: 2, holder: { fullName: 'Luis Pardo', email: 'luis@example.com', isBuyer: false, documentType: 'nie', documentLast4: '567L' } }));
    expect(await store.changeHolder('tkt-1', { useProfile: true })).toBeTrue();
    expect(store.tickets()[0].holder?.fullName).toBe('Luis Pardo');

    service.changeHolder.and.rejectWith(new HttpErrorResponse({ status: 409, error: { code: 'HOLDER_CHANGE_CLOSED' } }));
    expect(await store.changeHolder('tkt-1', { useProfile: true })).toBeFalse();
    expect(store.changeError()).toContain('24 horas');
    expect(store.changing()).toBeNull();
  });

  it('canChangeHolder: la compré yo, sin usar y a más de 24 h', () => {
    expect(canChangeHolder(ticket(), NOW)).toBeTrue();
    expect(canChangeHolder(ticket({ boughtByMe: false }), NOW)).toBeFalse();
    expect(canChangeHolder(ticket({ state: 'checked_in' }), NOW)).toBeFalse();
    expect(canChangeHolder(ticket({ startAt: '2026-12-11T06:00:00.000Z' }), NOW)).toBeFalse();
  });
});
