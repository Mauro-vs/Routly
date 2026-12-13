import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Experience } from '../../../core/models/experience.model';
import { SalesStats } from '../../../core/models/sale.model';
import { SessionResetService } from '../../../core/services/session-reset.service';
import { DashboardInsightsService } from './dashboard-insights.service';
import { DashboardInsightsStore } from './dashboard-insights.store';

const NOW = new Date(2026, 11, 14, 10);

describe('DashboardInsightsStore', () => {
  let api: jasmine.SpyObj<DashboardInsightsService>;
  let store: DashboardInsightsStore;

  beforeEach(() => {
    api = jasmine.createSpyObj<DashboardInsightsService>('api', ['salesStats', 'recentOrders', 'recentReviews', 'experiences', 'attendees']);
    api.salesStats.and.callFake(({ from }) => Promise.resolve({ netCents: Number(from.slice(5, 7)) * 100, tickets: 1 } as SalesStats));
    api.recentOrders.and.resolveTo([]);
    api.recentReviews.and.resolveTo({ items: [], total: 0 });
    api.experiences.and.resolveTo([
      { _id: 'e1', coverImage: { _id: 'i1', url: 'https://ejemplo.com/1.jpg' } },
      { _id: 'e2', coverImage: null },
    ] as Experience[]);
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), { provide: DashboardInsightsService, useValue: api }],
    });
    store = TestBed.inject(DashboardInsightsStore);
  });

  it('pide las cifras de cada mes y las de los mismos días del pasado', async () => {
    await store.load(NOW);
    expect(api.salesStats).toHaveBeenCalledTimes(7);
    expect(api.salesStats).toHaveBeenCalledWith({ from: '2026-11-01', to: '2026-11-14' });
    const figures = store.sales().data!;
    expect(figures.months.map((item) => item.netCents)).toEqual([700, 800, 900, 1000, 1100, 1200]);
    expect(figures.sameDays.netCents).toBe(1100);
    expect([...store.covers().keys()]).toEqual(['e1']);
  });

  it('si pagos falla, lo demás llega igual; al reintentar se recupera', async () => {
    api.salesStats.and.rejectWith(new Error('503'));
    await store.load(NOW);
    expect(store.sales().status).toBe('error');
    expect(store.reviews().status).toBe('ready');

    api.salesStats.and.resolveTo({ netCents: 1, tickets: 1 } as SalesStats);
    await store.load(NOW);
    expect(store.sales().status).toBe('ready');
  });

  it('los asistentes solo se piden a mano, y al recargar se cierra la lista', async () => {
    api.attendees.and.resolveTo([{ ticketId: 't1', fullName: 'Marta Ruiz', state: 'valid' }]);
    await store.load(NOW);
    expect(api.attendees).not.toHaveBeenCalled();
    await store.loadAttendees('d1');
    expect(store.attendees()?.data?.length).toBe(1);
    await store.load(NOW);
    expect(store.attendees()).toBeNull();
  });

  it('lo que llega después de cerrar sesión no se guarda', async () => {
    const loading = store.load(NOW);
    TestBed.inject(SessionResetService).resetAll();
    await loading;
    expect(store.sales()).toEqual({ status: 'loading', data: null });
  });
});
