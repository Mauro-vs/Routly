import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BookingService } from '../booking/booking.service';
import { OrderService } from './order.service';
import { PaymentService } from './payment.service';
import { order, paidOrder } from './testing/checkout.fixtures';

describe('OrderService, PaymentService y BookingService', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('crear el pedido: POST /api/orders con expectedTotal y la Idempotency-Key', async () => {
    const key = '3f1c9a52-7b4e-4d2a-9c61-0e8f5b2d7a14';
    const created = TestBed.inject(OrderService).create(240, key);
    const request = http.expectOne('/api/orders');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ expectedTotal: 240 });
    expect(request.request.headers.get('Idempotency-Key')).toBe(key);
    request.flush({ data: order() }, { status: 201, statusText: 'Created' });
    expect(await created).toEqual(order());
  });

  it('leer, mis pedidos y cancelar', async () => {
    const service = TestBed.inject(OrderService);
    const found = service.find('ord-1');
    http.expectOne('/api/orders/ord-1').flush({ data: order() });
    expect((await found)._id).toBe('ord-1');

    const mine = service.mine();
    http.expectOne('/api/orders/mine').flush({ data: [order()] });
    expect((await mine).length).toBe(1);

    const cancelled = service.cancel('ord-1');
    const request = http.expectOne('/api/orders/ord-1/cancel');
    expect(request.request.method).toBe('PATCH');
    request.flush({ data: order({ state: 'cancelled' }) });
    expect((await cancelled).state).toBe('cancelled');
  });

  it('pagar: el intent y la confirmación, sin importe en el body', async () => {
    const service = TestBed.inject(PaymentService);
    const intent = service.intent('ord-1');
    const intentRequest = http.expectOne('/api/payments/ord-1/intent');
    expect(intentRequest.request.method).toBe('POST');
    expect(intentRequest.request.body).toEqual({});
    intentRequest.flush({ data: { clientSecret: 'pi_1_secret', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' } });
    expect((await intent).clientSecret).toBe('pi_1_secret');

    const confirmed = service.confirm('ord-1');
    http.expectOne('/api/payments/ord-1/confirm').flush({ data: paidOrder() });
    expect((await confirmed).state).toBe('paid');
  });

  it('mis reservas: GET /api/profile/me/bookings', async () => {
    const booking = TestBed.inject(BookingService);
    expect(booking.available).toBeTrue();
    const mine = booking.mine();
    http.expectOne('/api/profile/me/bookings').flush({ data: [] });
    expect(await mine).toEqual([]);
  });
});
