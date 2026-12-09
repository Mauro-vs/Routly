import { HttpErrorResponse } from '@angular/common/http';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { BookingService } from './booking.service';
import { MyBookingsStore } from './my-bookings.store';

describe('MyBookingsStore', () => {
  let service: jasmine.SpyObj<BookingService>;
  let store: MyBookingsStore;

  beforeEach(() => {
    service = jasmine.createSpyObj<BookingService>('BookingService', ['mine']);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), MyBookingsStore, { provide: BookingService, useValue: service }],
    });
    store = TestBed.inject(MyBookingsStore);
  });

  it('carga mis reservas', async () => {
    service.mine.and.resolveTo([]);
    const load = store.load();
    expect(store.status()).toBe('loading');
    await load;
    expect(store.status()).toBe('ready');
    expect(store.isEmpty()).toBeTrue();
  });

  it('si falla: error, con el motivo en español', async () => {
    service.mine.and.rejectWith(new HttpErrorResponse({ status: 0 }));
    await store.load();
    expect(store.status()).toBe('error');
    expect(store.error()).toContain('No hemos podido conectar');
  });
});
