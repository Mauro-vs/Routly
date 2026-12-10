import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BookingService } from '../booking/booking.service';
import { OrderService } from './order.service';
import { PaymentService } from './payment.service';
import { paymentsOrder } from './testing/checkout.fixtures';

describe('OrderService, PaymentService y BookingService (servicio de pagos)', () => {
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('crear el pedido: POST /payments/checkout con expectedTotal y la Idempotency-Key', async () => {
    const key = '3f1c9a52-7b4e-4d2a-9c61-0e8f5b2d7a14';
    const created = TestBed.inject(OrderService).create(240, key);
    const request = http.expectOne('/payments/checkout');
    expect(request.request.method).toBe('POST');
    expect(request.request.body).toEqual({ expectedTotal: 240 });
    expect(request.request.headers.get('Idempotency-Key')).toBe(key);
    request.flush({ data: paymentsOrder() }, { status: 201, statusText: 'Created' });
    const order = await created;
    // Pasado a lo que pinta la web: euros en las líneas y una "reserva" por entrada
    expect([order.total, order.items[0].unitPrice, order.items[0].subtotal]).toEqual([240, 120, 240]);
    expect(order.payment?.state).toBe('pending');
    expect(order.bookings.map((booking) => [booking.code, booking.seats, booking.state])).toEqual([
      ['RTL-TKT-261209-AB12C', 1, 'pending_payment'],
      ['RTL-TKT-261209-CD34E', 1, 'pending_payment'],
    ]);
  });

  it('leer, mis pedidos y cancelar en /payments/orders', async () => {
    const service = TestBed.inject(OrderService);
    const found = service.find('ord-1');
    http.expectOne('/payments/orders/ord-1').flush({ data: paymentsOrder() });
    expect((await found)._id).toBe('ord-1');

    const mine = service.mine();
    http.expectOne('/payments/orders/mine').flush({ data: [paymentsOrder({ tickets: undefined })] });
    expect((await mine)[0].bookings).toEqual([]);

    const cancelled = service.cancel('ord-1');
    const request = http.expectOne('/payments/orders/ord-1/cancel');
    expect(request.request.method).toBe('PATCH');
    request.flush({ data: paymentsOrder({ state: 'cancelled' }) });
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
    http.expectOne('/payments/orders/ord-1/confirm').flush({
      data: paymentsOrder({
        state: 'paid',
        paidAt: '2026-12-09T16:04:00.000Z',
        payment: { state: 'paid', amountCents: 24000, lastError: null, paidAt: '2026-12-09T16:04:00.000Z' },
        tickets: [{ _id: 'tkt-1', code: 'RTL-TKT-261209-AB12C', state: 'valid', orderItemId: 'item-1', departureId: 'dep-1', priceCents: 12000 }],
      }),
    });
    const paid = await confirmed;
    expect([paid.state, paid.payment?.state, paid.bookings[0].state]).toEqual(['paid', 'paid', 'confirmed']);
  });

  it('mis reservas: salen de mis compras (/payments/orders/mine), de la salida más próxima a la más lejana', async () => {
    const booking = TestBed.inject(BookingService);
    expect(booking.available).toBeTrue();
    const mine = booking.mine();
    const later = paymentsOrder({ _id: 'ord-2', code: 'RTL-ORD-261209-LATER', state: 'paid', tickets: undefined });
    later.items = [{ ...later.items[0], _id: 'item-2', startAt: '2026-12-20T07:00:00.000Z' }];
    http.expectOne('/payments/orders/mine?limit=50').flush({ data: [later, paymentsOrder({ tickets: undefined })] });
    const bookings = await mine;
    expect(bookings.map((one) => [one.code, one.state, one.totalPrice, one.departure?.sku])).toEqual([
      ['RTL-ORD-261209-4KX7P', 'pending_payment', 240, 'RTL-DEP-261108-7QX2M'],
      ['RTL-ORD-261209-LATER', 'confirmed', 240, 'RTL-DEP-261108-7QX2M'],
    ]);
    expect(bookings[0].experience?.slug).toBe('pirineo-en-moto');
  });
});
