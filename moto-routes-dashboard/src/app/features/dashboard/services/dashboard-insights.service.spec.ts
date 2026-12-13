import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../../environments/environment';
import { DashboardInsightsService } from './dashboard-insights.service';

describe('DashboardInsightsService', () => {
  let service: DashboardInsightsService;
  let http: HttpTestingController;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    service = TestBed.inject(DashboardInsightsService);
    http = TestBed.inject(HttpTestingController);
  });

  afterEach(() => http.verify());

  it('las ventas y los asistentes, del servicio de pagos, desenvolviendo { data }', async () => {
    const stats = service.salesStats({ from: '2026-12-01', to: '2026-12-14' });
    http.expectOne(`${environment.paymentsUrl}/admin/orders/stats?from=2026-12-01&to=2026-12-14`).flush({ data: { netCents: 5 } });
    expect((await stats).netCents).toBe(5);

    const orders = service.recentOrders(5);
    http.expectOne(`${environment.paymentsUrl}/admin/orders?page=1&limit=5`).flush({ data: [] });
    expect(await orders).toEqual([]);

    const attendees = service.attendees('d1');
    http.expectOne(`${environment.paymentsUrl}/host/departures/d1/attendees`).flush({ data: { attendees: [], counters: {} } });
    expect(await attendees).toEqual([]);
  });

  it('las opiniones y las experiencias, de la API', async () => {
    const reviews = service.recentReviews(100);
    http
      .expectOne(`${environment.apiUrl}/reviews?sort=-createdAt&page=1&limit=100`)
      .flush([], { headers: { 'X-Total-Count': '103' } });
    expect(await reviews).toEqual({ items: [], total: 103 });

    const experiences = service.experiences();
    http.expectOne(`${environment.apiUrl}/experiences`).flush([]);
    expect(await experiences).toEqual([]);
  });
});
