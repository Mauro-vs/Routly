import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CHECK_IN_CLOCK, CHECK_IN_POLL_MS, CheckInStore } from './check-in.store';
import { GuideService } from './guide.service';
import { attendee, attendeeList, checkInResult } from './testing/guide.fixtures';

const conflict = (code: string, extra: Record<string, unknown> = {}) =>
  new HttpErrorResponse({ status: 409, error: { statusCode: 409, message: 'x', code, ...extra } });

describe('CheckInStore', () => {
  let store: CheckInStore;
  let service: jasmine.SpyObj<GuideService>;
  let now: number;
  let vibrate: jasmine.Spy;

  beforeEach(async () => {
    now = new Date('2026-12-13T06:30:00.000Z').getTime();
    service = jasmine.createSpyObj<GuideService>('GuideService', ['attendees', 'checkIn', 'undo']);
    service.attendees.and.resolveTo(attendeeList());
    vibrate = jasmine.createSpy('vibrate');
    Object.defineProperty(navigator, 'vibrate', { value: vibrate, configurable: true });
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        CheckInStore,
        { provide: GuideService, useValue: service },
        { provide: CHECK_IN_CLOCK, useValue: () => now },
        { provide: CHECK_IN_POLL_MS, useValue: 60_000 },
      ],
    });
    store = TestBed.inject(CheckInStore);
    await store.load('dep-1');
  });

  afterEach(() => delete (navigator as unknown as Record<string, unknown>)['vibrate']);

  it('carga la lista con su contador y busca por nombre, código o documento', () => {
    expect(store.status()).toBe('ready');
    expect(store.counters()).toEqual({ checkedIn: 0, valid: 2, sold: 2 });
    store.setQuery('pardo');
    expect(store.attendees().map((one) => one.ticketId)).toEqual(['tkt-2']);
    store.setQuery('ab12c');
    expect(store.attendees().map((one) => one.ticketId)).toEqual(['tkt-1']);
    store.setQuery('567l');
    expect(store.attendees().map((one) => one.ticketId)).toEqual(['tkt-2']);
  });

  it('un QR bueno: tarjeta verde con el nombre y el documento, vibra, sube el contador y refresca', async () => {
    service.checkIn.and.resolveTo(checkInResult());
    service.attendees.and.resolveTo(attendeeList({ counters: { checkedIn: 1, valid: 1, sold: 2 } }));
    await store.scan('token-1');
    expect(service.checkIn).toHaveBeenCalledWith({ token: 'token-1' });
    expect(store.card()).toEqual(jasmine.objectContaining({ tone: 'ok', title: 'Marta Ruiz', ticketId: 'tkt-1' }));
    expect(store.card()?.detail).toContain('DNI •••• 678Z');
    expect(vibrate).toHaveBeenCalledWith([80]);
    expect(store.counters().checkedIn).toBe(1);
    expect(service.attendees).toHaveBeenCalledTimes(2);
  });

  it('el mismo QR en menos de 3 s no cuenta; pasado ese tiempo, sí', async () => {
    service.checkIn.and.resolveTo(checkInResult());
    await store.scan('token-1');
    now += 1_000;
    await store.scan('token-1');
    expect(service.checkIn).toHaveBeenCalledTimes(1);
    now += 3_000;
    service.checkIn.and.rejectWith(conflict('ALREADY_CHECKED_IN', { checkedInAt: '2026-12-13T06:30:00.000Z', holder: { fullName: 'Marta Ruiz' } }));
    await store.scan('token-1');
    expect(service.checkIn).toHaveBeenCalledTimes(2);
    expect(store.card()).toEqual(jasmine.objectContaining({ tone: 'warn', title: 'Ya ha entrado' }));
    expect(store.card()?.detail).toContain('Marta Ruiz a las');
    expect(vibrate).toHaveBeenCalledWith([80, 60, 80]);
  });

  it('ámbar: QR viejo o fuera de hora; rojo: QR que no es de Routly', async () => {
    service.checkIn.and.rejectWith(conflict('QR_SUPERSEDED'));
    await store.scan('viejo');
    expect([store.card()?.tone, store.card()?.detail]).toEqual(['warn', jasmine.stringContaining('cambió de titular')]);
    service.checkIn.and.rejectWith(conflict('CHECKIN_OUT_OF_WINDOW'));
    await store.scan('temprano');
    expect(store.card()?.tone).toBe('warn');
    service.checkIn.and.rejectWith(new HttpErrorResponse({ status: 400, error: { code: 'QR_INVALID' } }));
    await store.scan('otro');
    expect([store.card()?.tone, store.card()?.detail]).toEqual(['bad', 'Este QR no es una entrada de Routly.']);
    expect(vibrate).toHaveBeenCalledWith([300]);
  });

  it('una entrada de otra salida mía: entra, pero en ámbar', async () => {
    service.checkIn.and.resolveTo(checkInResult({ experience: { title: 'Otra ruta', departureId: 'dep-9', startAt: '', endAt: '' } }));
    await store.scan('token-otra');
    expect(store.card()).toEqual(jasmine.objectContaining({ tone: 'warn', title: 'Dentro, pero es de otra salida', ticketId: 'tkt-1' }));
  });

  it('el código a mano, en mayúsculas', async () => {
    service.checkIn.and.resolveTo(checkInResult());
    expect(await store.checkCode('  rtl-tkt-261209-ab12c ')).toBeTrue();
    expect(service.checkIn).toHaveBeenCalledWith({ ticketCode: 'RTL-TKT-261209-AB12C' });
    expect(await store.checkCode('   ')).toBeFalse();
  });

  it('deshacer: en los 10 minutos siguientes (en la fila); el contador baja', async () => {
    const inside = attendee({ state: 'checked_in', checkedInAt: new Date(now - 5 * 60_000).toISOString() });
    expect(store.canUndo(inside)).toBeTrue();
    expect(store.canUndo({ ...inside, checkedInAt: new Date(now - 11 * 60_000).toISOString() })).toBeFalse();
    expect(store.canUndo(attendee())).toBeFalse();

    service.undo.and.resolveTo({ ticket: { _id: 'tkt-1', code: 'RTL-TKT-261209-AB12C', state: 'valid' }, counters: { checkedIn: 0, valid: 2, sold: 2 } });
    await store.undo('tkt-1');
    expect(service.undo).toHaveBeenCalledWith('tkt-1');
    expect(store.card()?.title).toBe('Check-in deshecho');
    service.undo.and.rejectWith(conflict('CHECKIN_UNDO_EXPIRED'));
    await store.undo('tkt-1');
    expect(store.card()?.detail).toContain('10 minutos');
  });

  it('al volver a la pestaña refresca la lista', async () => {
    const before = service.attendees.calls.count();
    document.dispatchEvent(new Event('visibilitychange'));
    await new Promise((resolve) => setTimeout(resolve));
    expect(service.attendees.calls.count()).toBe(before + (document.visibilityState === 'visible' ? 1 : 0));
  });
});

describe('CheckInStore, el refresco cada 15 s', () => {
  it('pide la lista otra vez cada CHECK_IN_POLL_MS', async () => {
    jasmine.clock().install();
    try {
      const service = jasmine.createSpyObj<GuideService>('GuideService', ['attendees']);
      service.attendees.and.resolveTo(attendeeList());
      TestBed.configureTestingModule({
        providers: [provideZonelessChangeDetection(), CheckInStore, { provide: GuideService, useValue: service }, { provide: CHECK_IN_POLL_MS, useValue: 15_000 }],
      });
      const store = TestBed.inject(CheckInStore);
      await store.load('dep-1');
      jasmine.clock().tick(15_000);
      jasmine.clock().tick(15_000);
      expect(service.attendees).toHaveBeenCalledTimes(3);
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
