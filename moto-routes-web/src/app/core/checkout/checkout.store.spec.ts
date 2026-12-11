import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CHECKOUT_CLOCK, CHECKOUT_POLL_DELAYS, CheckoutStore } from './checkout.store';
import { Order, PaymentIntentInfo } from './checkout.models';
import { OrderService } from './order.service';
import { PaymentService } from './payment.service';
import { StripeService } from './stripe.service';
import { FAKE_ELEMENTS, FakeStripeService, order, paidOrder } from './testing/checkout.fixtures';

const EXPIRES = new Date('2026-12-09T16:15:00.000Z').getTime();
const INTENT: PaymentIntentInfo = { clientSecret: 'pi_1_secret_x', amountCents: 24000, currency: 'EUR', expiresAt: '2026-12-09T16:15:00.000Z' };

const apiError = (status: number, code?: string) => new HttpErrorResponse({ status, error: { statusCode: status, message: 'x', ...(code && { code }) } });
const processing = (): Order => order({ payment: { ...order().payment!, state: 'processing' } });

describe('CheckoutStore', () => {
  let store: CheckoutStore;
  let stripe: FakeStripeService;
  let orders: jasmine.SpyObj<OrderService>;
  let payments: jasmine.SpyObj<PaymentService>;
  let now: number;

  beforeEach(() => {
    now = EXPIRES - 10 * 60 * 1000; // quedan 10 minutos
    stripe = new FakeStripeService();
    orders = jasmine.createSpyObj<OrderService>('OrderService', ['find', 'cancel']);
    payments = jasmine.createSpyObj<PaymentService>('PaymentService', ['intent', 'confirm']);
    orders.find.and.resolveTo(order());
    payments.intent.and.resolveTo(INTENT);
    payments.confirm.and.resolveTo(paidOrder());
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        CheckoutStore,
        { provide: OrderService, useValue: orders },
        { provide: PaymentService, useValue: payments },
        { provide: StripeService, useValue: stripe },
        { provide: CHECKOUT_POLL_DELAYS, useValue: [0, 0, 0] },
        { provide: CHECKOUT_CLOCK, useValue: () => now },
      ],
    });
    store = TestBed.inject(CheckoutStore);
  });

  it('start: lee el pedido, pide su PaymentIntent y queda listo, con la cuenta atrás', async () => {
    await store.start('ord-1');
    expect(orders.find).toHaveBeenCalledWith('ord-1', jasmine.any(AbortSignal));
    expect(store.phase()).toBe('ready');
    expect(store.clientSecret()).toBe('pi_1_secret_x');
    expect(store.secondsLeft()).toBe(600);
    expect(store.canPay()).toBeTrue();
    expect(store.canCancel()).toBeTrue();
  });

  it('recargar la página pide el intent otra vez y recibe el mismo (la API no crea otro cobro)', async () => {
    await store.start('ord-1');
    await store.start('ord-1');
    expect(payments.intent).toHaveBeenCalledTimes(2);
    expect(store.clientSecret()).toBe('pi_1_secret_x');
  });

  it('pagar: Stripe sin error → /confirm → pagado', async () => {
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(stripe.calls).toBe(1);
    expect(payments.confirm).toHaveBeenCalledOnceWith('ord-1');
    expect(store.phase()).toBe('paid');
    expect(store.order()?.tickets?.[0].state).toBe('valid');
    // El banco vuelve al detalle de la compra
    expect(stripe.returnUrl).toBe(`${location.origin}/mi-cuenta/compras/ord-1`);
    expect(store.canPay()).toBeFalse();
  });

  it('un doble clic no paga dos veces', async () => {
    await store.start('ord-1');
    stripe.hold = true;
    const first = store.pay(FAKE_ELEMENTS);
    const second = store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('paying');
    expect(store.canPay()).toBeFalse();
    await new Promise((resolve) => setTimeout(resolve));
    stripe.release();
    await Promise.all([first, second]);
    expect(stripe.calls).toBe(1);
    expect(payments.confirm).toHaveBeenCalledTimes(1);
  });

  it('processing: vuelve a preguntar hasta que está pagado', async () => {
    payments.confirm.and.returnValues(Promise.resolve(processing()), Promise.resolve(processing()), Promise.resolve(paidOrder()));
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(payments.confirm).toHaveBeenCalledTimes(3);
    expect(store.phase()).toBe('paid');
  });

  it('processing que no termina: se queda en processing tras tres reintentos', async () => {
    payments.confirm.and.resolveTo(processing());
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(payments.confirm).toHaveBeenCalledTimes(4);
    expect(store.phase()).toBe('processing');
  });

  it('tarjeta rechazada: failed con el mensaje de Stripe, y se puede reintentar', async () => {
    stripe.results = [{ error: { type: 'card_error', message: 'Tu tarjeta ha sido rechazada.' } }];
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('failed');
    expect(store.error()).toBe('Tu tarjeta ha sido rechazada.');
    expect(payments.confirm).not.toHaveBeenCalled();
    expect(store.canPay()).toBeTrue();

    await store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('paid');
    expect(store.error()).toBeNull();
  });

  it('la API dice PAYMENT_FAILED: failed y se puede reintentar', async () => {
    payments.confirm.and.rejectWith(apiError(402, 'PAYMENT_FAILED'));
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('failed');
    expect(store.error()).toContain('rechazado');
    expect(store.canPay()).toBeTrue();
  });

  it('sin respuesta al confirmar: no se vuelve a pagar, se comprueba (checkAgain)', async () => {
    payments.confirm.and.returnValues(Promise.reject(apiError(0)), Promise.resolve(paidOrder()));
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('processing');
    expect(store.error()).toContain('comprobar el pago');
    expect(store.canPay()).toBeFalse();
    await store.checkAgain();
    expect(store.phase()).toBe('paid');
    expect(stripe.calls).toBe(1);
  });

  it('vuelta del banco (3D Secure): confirma sin pedir nada al rider', async () => {
    await store.resume('ord-1', { payment_intent: 'pi_1', redirect_status: 'succeeded' });
    expect(stripe.calls).toBe(0);
    expect(payments.intent).not.toHaveBeenCalled();
    expect(payments.confirm).toHaveBeenCalledOnceWith('ord-1');
    expect(store.phase()).toBe('paid');
  });

  it('vuelta del banco sin autorizar: el formulario otra vez, con el aviso', async () => {
    await store.resume('ord-1', { payment_intent: 'pi_1', redirect_status: 'failed' });
    expect(store.phase()).toBe('failed');
    expect(store.error()).toContain('no ha autorizado');
    expect(store.clientSecret()).toBe('pi_1_secret_x');
  });

  it('sin parámetros del banco, resume es un start', async () => {
    await store.resume('ord-1', {});
    expect(store.phase()).toBe('ready');
  });

  it('la cuenta atrás llega a cero sin pagar: caducado', async () => {
    await store.start('ord-1');
    now = EXPIRES - 1000;
    store.tick();
    expect(store.secondsLeft()).toBe(1);
    expect(store.phase()).toBe('ready');
    now = EXPIRES;
    store.tick();
    expect(store.secondsLeft()).toBe(0);
    expect(store.phase()).toBe('expired');
    expect(store.error()).toContain('Se acabó el tiempo');
    expect(store.canPay()).toBeFalse();
  });

  it('la cuenta atrás no corta un pago en marcha', async () => {
    await store.start('ord-1');
    stripe.hold = true;
    const paying = store.pay(FAKE_ELEMENTS);
    now = EXPIRES + 1000;
    store.tick();
    expect(store.phase()).toBe('paying');
    await new Promise((resolve) => setTimeout(resolve));
    stripe.release();
    await paying;
    expect(store.phase()).toBe('paid');
  });

  it('un pedido ya pagado, caducado, cancelado o reembolsado no pide intent', async () => {
    for (const [found, phase] of [
      [paidOrder(), 'paid'],
      [order({ state: 'expired' }), 'expired'],
      [order({ state: 'cancelled' }), 'cancelled'],
      [order({ state: 'expired', payment: { ...order().payment!, state: 'refunded' } }), 'refunded'],
    ] as const) {
      orders.find.and.resolveTo(found);
      await store.start('ord-1');
      expect(store.phase()).toBe(phase);
    }
    expect(payments.intent).not.toHaveBeenCalled();
  });

  it('un pending con el tiempo ya pasado es caducado, sin intent', async () => {
    now = EXPIRES + 5000;
    await store.start('ord-1');
    expect(store.phase()).toBe('expired');
    expect(payments.intent).not.toHaveBeenCalled();
  });

  it('pagó tarde y ya no había plazas: reembolsado', async () => {
    payments.confirm.and.rejectWith(apiError(409, 'PAYMENT_REFUNDED'));
    await store.start('ord-1');
    await store.pay(FAKE_ELEMENTS);
    expect(store.phase()).toBe('refunded');
    expect(store.error()).toContain('devuelto el dinero');
  });

  it('no se puede leer el pedido: error, con el motivo', async () => {
    orders.find.and.rejectWith(apiError(404, 'ORDER_NOT_FOUND'));
    await store.start('ord-x');
    expect(store.phase()).toBe('error');
    expect(store.error()).toBe('No encontramos ese pedido.');
  });

  it('cancelar: el pedido pasa a cancelled', async () => {
    orders.cancel.and.resolveTo(order({ state: 'cancelled', cancelledAt: '2026-12-09T16:05:00.000Z' }));
    await store.start('ord-1');
    expect(await store.cancel()).toBeTrue();
    expect(orders.cancel).toHaveBeenCalledOnceWith('ord-1');
    expect(store.phase()).toBe('cancelled');
    expect(store.canCancel()).toBeFalse();
  });
});
