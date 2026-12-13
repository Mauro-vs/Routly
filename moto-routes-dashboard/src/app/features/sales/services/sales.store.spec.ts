import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { ApiError } from '../../../core/models/api-error.model';
import { ErrorHandlerService } from '../../../core/services/error-handler.service';
import { NotificationService } from '../../../core/services/notification.service';
import { sale, stats } from '../testing';
import { SalesService } from './sales.service';
import { SalesStore, lastDays } from './sales.store';

describe('SalesStore', () => {
  let store: SalesStore;
  let service: jasmine.SpyObj<SalesService>;
  let errors: jasmine.SpyObj<ErrorHandlerService>;

  beforeEach(() => {
    service = jasmine.createSpyObj<SalesService>('SalesService', ['list', 'stats', 'exportCsv']);
    service.list.and.resolveTo({ items: [sale()], total: 1 });
    service.stats.and.resolveTo(stats());
    errors = jasmine.createSpyObj<ErrorHandlerService>('ErrorHandlerService', ['handle']);
    errors.handle.and.callFake((error) => error as ApiError);
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        { provide: SalesService, useValue: service },
        { provide: ErrorHandlerService, useValue: errors },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success']) },
      ],
    });
    store = TestBed.inject(SalesStore);
  });

  it('carga la página y las cifras; cambiar el estado o el texto no vuelve a pedir las cifras', async () => {
    await store.load();
    expect(store.status()).toBe('ready');
    expect(store.rows().length).toBe(1);
    expect(store.stats()?.netCents).toBe(45000);

    await store.setFilters({ state: 'paid', q: 'marta' });
    expect(service.list).toHaveBeenCalledWith(jasmine.objectContaining({ state: 'paid', q: 'marta' }), 1, store.pageSize);
    expect(service.stats).toHaveBeenCalledTimes(1);
    expect(store.hasFilters()).toBeTrue();

    await store.setFilters({ from: '2026-12-01' });
    expect(service.stats).toHaveBeenCalledTimes(2);
  });

  it('cambiar un filtro vuelve a la primera página', async () => {
    await store.setPage(3);
    expect(store.page()).toBe(3);
    await store.setFilters({ q: 'x' });
    expect(store.page()).toBe(1);
  });

  it('una respuesta que llega tarde no pisa la última', async () => {
    let resolveSlow!: (value: { items: ReturnType<typeof sale>[]; total: number }) => void;
    service.list.and.returnValues(new Promise((resolve) => (resolveSlow = resolve)), Promise.resolve({ items: [sale({ code: 'NUEVA' })], total: 1 }));
    const slow = store.setFilters({ q: 'a' });
    await store.setFilters({ q: 'ab' });
    resolveSlow({ items: [sale({ code: 'VIEJA' })], total: 1 });
    await slow;
    expect(store.rows()[0].code).toBe('NUEVA');
  });

  it('si falla, error con el motivo', async () => {
    service.list.and.rejectWith(new ApiError({ status: 503, type: 'server', message: 'x' }));
    await store.load();
    expect(store.status()).toBe('error');
    expect(store.error()?.status).toBe(503);
    expect(errors.handle).toHaveBeenCalledWith(jasmine.any(ApiError), { pageLoad: true });
  });

  it('lastDays: hoy y los 29 anteriores', () => {
    expect(lastDays(30, new Date(2026, 11, 13))).toEqual({ from: '2026-11-14', to: '2026-12-13' });
  });
});
