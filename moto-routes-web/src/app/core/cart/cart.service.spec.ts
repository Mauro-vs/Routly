import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { CartService } from './cart.service';
import { cart } from './testing/cart.fixtures';

describe('CartService', () => {
  let service: CartService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(CartService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('add manda la Idempotency-Key en la cabecera y desenvuelve { data }', async () => {
    const key = '3f1c9a52-7b4e-4d2a-9c61-0e8f5b2d7a14';
    const added = service.add({ departureId: 'dep-a', quantity: 1 }, key);
    const request = http.expectOne('/api/cart/items');
    expect(request.request.method).toBe('POST');
    expect(request.request.headers.get('Idempotency-Key')).toBe(key);
    expect(request.request.body).toEqual({ departureId: 'dep-a', quantity: 1 });
    request.flush({ data: cart() });
    expect(await added).toEqual(cart());
  });
});
