import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { sale, saleDetail, stats } from '../testing';
import { SalesService, filterParams } from './sales.service';

/** Cada método llama al endpoint del servicio de pagos y desenvuelve { data } */
describe('SalesService', () => {
  let service: SalesService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(SalesService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('solo manda los filtros con valor', () => {
    expect(filterParams({ state: '', q: 'marta', from: '2026-12-01', to: '' })).toEqual({ q: 'marta', from: '2026-12-01' });
  });

  it('GET /payments/admin/orders con filtros y página; el total, de X-Total-Count', async () => {
    const promise = service.list({ state: 'paid', q: '', from: '', to: '' }, 2, 20);
    const request = http.expectOne((req) => req.url === '/payments/admin/orders');
    expect(request.request.params.get('state')).toBe('paid');
    expect(request.request.params.has('q')).toBeFalse();
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('limit')).toBe('20');
    request.flush({ data: [sale()] }, { headers: { 'X-Total-Count': '41' } });
    expect(await promise).toEqual({ items: [sale()], total: 41 });
  });

  it('GET /payments/admin/orders/stats con el rango', async () => {
    const promise = service.stats({ from: '2026-12-01', to: '2026-12-31' });
    const request = http.expectOne((req) => req.url === '/payments/admin/orders/stats');
    expect(request.request.params.get('from')).toBe('2026-12-01');
    request.flush({ data: stats() });
    expect((await promise).netCents).toBe(45000);
  });

  it('GET /payments/admin/orders/:id y POST .../refund con las entradas y el motivo', async () => {
    const detail = service.detail('o1');
    http.expectOne('/payments/admin/orders/o1').flush({ data: saleDetail() });
    expect((await detail).timeline.length).toBe(2);

    const refund = service.refund('o1', { ticketIds: ['t1'], reason: 'No puede venir' });
    const request = http.expectOne('/payments/admin/orders/o1/refund');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ ticketIds: ['t1'], reason: 'No puede venir' });
    request.flush({ data: sale({ refundedCents: 9000 }) });
    expect((await refund).refundedCents).toBe(9000);
  });

  it('el CSV: GET /payments/admin/orders.csv como blob, con el nombre de Content-Disposition', async () => {
    const promise = service.exportCsv({ state: '', q: 'RTL', from: '', to: '' });
    const request = http.expectOne((req) => req.url === '/payments/admin/orders.csv');
    expect(request.request.responseType).toBe('blob');
    expect(request.request.params.get('q')).toBe('RTL');
    request.flush(new Blob(['Pedido;Creado']), { headers: { 'Content-Disposition': 'attachment; filename="ventas-2026-12-13.csv"' } });
    const { filename } = await promise;
    expect(filename).toBe('ventas-2026-12-13.csv');
  });
});
