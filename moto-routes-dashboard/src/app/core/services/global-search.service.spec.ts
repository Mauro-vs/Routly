import { provideHttpClient } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { environment } from '../../../environments/environment';
import { GlobalSearchService } from './global-search.service';

describe('GlobalSearchService', () => {
  it('pregunta a las cuatro secciones con q, y si una falla las demás llegan', async () => {
    TestBed.configureTestingModule({
      providers: [provideZonelessChangeDetection(), provideHttpClient(), provideHttpClientTesting()],
    });
    const http = TestBed.inject(HttpTestingController);
    const result = TestBed.inject(GlobalSearchService).search('marta');

    const query = '?q=marta&page=1&limit=4';
    http.expectOne(`${environment.apiUrl}/routes${query}`).flush([{ _id: 'r1', title: 'Calas', slug: 'calas', distance: 90 }]);
    http.expectOne(`${environment.apiUrl}/experiences${query}`).flush([]);
    http.expectOne(`${environment.apiUrl}/users${query}`).flush([{ _id: 'u1', name: 'Marta Gil', email: 'marta@routly.dev', slug: 'marta-gil' }]);
    http.expectOne(`${environment.paymentsUrl}/admin/orders${query}`).flush(null, { status: 503, statusText: 'x' });

    const [routes, experiences, users, sales] = await result;
    expect(routes!.hits).toEqual([{ id: 'r1', title: 'Calas', detail: '90 km', path: ['/routes', 'calas'], photo: null }]);
    expect(experiences).toEqual({ id: 'experiences', hits: [], failed: false });
    expect(users!.hits[0]!.path).toEqual(['/users', 'marta-gil']);
    expect(sales).toEqual({ id: 'sales', hits: [], failed: true });
    http.verify();
  });
});
