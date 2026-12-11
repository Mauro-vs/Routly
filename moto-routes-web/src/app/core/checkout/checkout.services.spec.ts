import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { TicketService } from '../tickets/ticket.service';
import { OrderService } from './order.service';
import { PaymentService } from './payment.service';
import { order, paidOrder, ticket } from './testing/checkout.fixtures';

describe('OrderService, PaymentService y TicketService (servicio de pagos)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('crear el pedido: POST /payments/checkout con expectedTotal, los titulares y la Idempotency-Key', async () => {
    const key = '3f1c9a52-7b4e-4d2a-9c61-0e8f5b2d7a14';
    const holders = [{ departureId: 'dep-1', tickets: [{ useProfile: true as const }] }];
    const created = TestBed.inject(OrderService).create(240, holders, key);
    const request = http.expectOne('/payments/checkout');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ expectedTotal: 240, holders });
    expect(request.request.headers.get('Idempotency-Key')).toBe(key);
    request.flush({ data: order() }, { status: 201, statusText: 'Created' });
    const created_ = await created;
    // Tal cual lo manda el servicio: céntimos en las líneas y una entrada por plaza
    expect([created_.totalCents, created_.items[0].unitPriceCents, created_.items[0].subtotalCents]).toEqual([24000, 12000, 24000]);
    expect(created_.tickets?.map((one) => [one.code, one.holder?.fullName])).toEqual([
      ['RTL-TKT-261209-AB12C', 'Marta Ruiz'],
      ['RTL-TKT-261209-CD34E', 'Luis Pardo'],
    ]);
  });

  it('leer, mis pedidos (página y límite) y cancelar en /payments/orders', async () => {
    const service = TestBed.inject(OrderService);
    const found = service.find('ord-1');
    http.expectOne('/payments/orders/ord-1').flush({ data: order() });
    expect((await found)._id).toBe('ord-1');

    const mine = service.mine();
    http.expectOne('/payments/orders/mine?page=1&limit=50').flush({ data: [order({ tickets: undefined })] });
    expect((await mine)[0].code).toBe('RTL-ORD-261209-4KX7P');

    const cancelled = service.cancel('ord-1');
    const request = http.expectOne('/payments/orders/ord-1/cancel');
    expect(request.request.method).toBe('PATCH');
    request.flush({ data: order({ state: 'cancelled' }) });
    expect((await cancelled).state).toBe('cancelled');
  });

  it('pagar: el intent y la confirmación, sin importe en el body', async () => {
    const service = TestBed.inject(PaymentService);
    const intent = service.intent('ord-1');
    const intentRequest = http.expectOne('/payments/orders/ord-1/intent');
    expect(intentRequest.request.method).toBe('POST');
    expect(intentRequest.request.body).toEqual({});
    intentRequest.flush({ data: { clientSecret: 'pi_1_secret', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' } });
    expect((await intent).clientSecret).toBe('pi_1_secret');

    const confirmed = service.confirm('ord-1');
    http.expectOne('/payments/orders/ord-1/confirm').flush({ data: paidOrder() });
    const paid = await confirmed;
    expect([paid.state, paid.payment?.state, paid.tickets?.[0].state]).toEqual(['paid', 'paid', 'valid']);
  });

  it('mis entradas: próximas o pasadas, una con su QR y cambiar el titular', async () => {
    const service = TestBed.inject(TicketService);
    const mine = service.mine('past');
    http.expectOne('/payments/tickets/mine?when=past&limit=50').flush({ data: [ticket()] });
    expect((await mine)[0].code).toBe('RTL-TKT-261209-AB12C');

    const found = service.find('tkt-1');
    http.expectOne('/payments/tickets/tkt-1').flush({ data: ticket() });
    expect((await found).qrToken).toContain('.');

    const changed = service.changeHolder('tkt-1', { useProfile: true });
    const request = http.expectOne('/payments/tickets/tkt-1/holder');
    expect(request.request.method).toBe('PATCH');
    expect(request.request.body).toEqual({ useProfile: true });
    request.flush({ data: ticket({ qrVersion: 2 }) });
    expect((await changed).qrVersion).toBe(2);
  });
});
