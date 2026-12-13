import { HttpContext, provideHttpClient, withInterceptors } from '@angular/common/http';
import { HttpTestingController, provideHttpClientTesting } from '@angular/common/http/testing';
import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { authInterceptor } from '../../auth/auth.interceptor';
import { errorInterceptor } from '../interceptors/error.interceptor';
import { REQUEST_TIMEOUT, timeoutInterceptor } from '../interceptors/timeout.interceptor';
import { ApiError } from '../models/api-error.model';
import { ApiStatusService } from './api-status.service';
import { ApiService } from './api.service';

const BASE = environment.apiUrl;

/** Espera a que una promesa falle y devuelve el motivo. */
async function rejection(promise: Promise<unknown>): Promise<unknown> {
  try {
    await promise;
  } catch (error) {
    return error;
  }
  throw new Error('La promesa no ha fallado');
}

describe('ApiService con sus interceptores', () => {
  let api: ApiService;
  let http: HttpTestingController;
  let status: ApiStatusService;

  beforeEach(() => {
    TestBed.configureTestingModule({
      providers: [
        provideZonelessChangeDetection(),
        provideHttpClient(withInterceptors([errorInterceptor, timeoutInterceptor, authInterceptor])),
        provideHttpClientTesting(),
      ],
    });
    api = TestBed.inject(ApiService);
    http = TestBed.inject(HttpTestingController);
    status = TestBed.inject(ApiStatusService);
  });

  afterEach(() => http.verify());

  it('antepone la URL base y devuelve el cuerpo en una promesa', async () => {
    const promise = api.get<{ ok: boolean }>('/routes');
    http.expectOne({ method: 'GET', url: `${BASE}/routes` }).flush({ ok: true });
    expect(await promise).toEqual({ ok: true });
  });

  it('getList envía los query params y lee el total de X-Total-Count', async () => {
    const promise = firstValueFrom(api.getList<{ id: number }>('/routes', { page: 2, limit: 12, q: 'pirineo' }));
    const request = http.expectOne((req) => req.url === `${BASE}/routes`);
    expect(request.request.params.get('page')).toBe('2');
    expect(request.request.params.get('q')).toBe('pirineo');
    request.flush([{ id: 1 }], { headers: { 'X-Total-Count': '37' } });

    expect(await promise).toEqual({ items: [{ id: 1 }], total: 37 });
  });

  it('getList sin la cabecera cuenta lo que ha llegado', async () => {
    const promise = firstValueFrom(api.getList<number>('/routes', { page: 1, limit: 12 }));
    http.expectOne((req) => req.url === `${BASE}/routes`).flush([1, 2]);

    expect(await promise).toEqual({ items: [1, 2], total: 2 });
  });

  it('las del servicio de pagos van tal cual y con la cookie de la sesión', async () => {
    const promise = api.get<unknown>(`${environment.paymentsUrl}/admin/orders/stats`);
    const request = http.expectOne(`${environment.paymentsUrl}/admin/orders/stats`);
    expect(request.request.withCredentials).toBeTrue();
    request.flush({ data: {} });
    expect(await promise).toEqual({ data: {} });
  });

  it('respeta una URL completa', async () => {
    const promise = api.get<unknown>('http://localhost:3000/health');
    http.expectOne('http://localhost:3000/health').flush({ ok: true });
    expect(await promise).toEqual({ ok: true });
  });

  it('envía el cuerpo en post, put y patch, y nada en un patch sin cuerpo', async () => {
    const body = { title: 'Ruta' };

    const post = api.post('/routes', body);
    const postRequest = http.expectOne({ method: 'POST', url: `${BASE}/routes` });
    expect(postRequest.request.body).toEqual(body);
    postRequest.flush({});

    const put = api.put('/routes/1', body);
    http.expectOne({ method: 'PUT', url: `${BASE}/routes/1` }).flush({});

    const patch = api.patch('/routes/1/delete');
    const patchRequest = http.expectOne({ method: 'PATCH', url: `${BASE}/routes/1/delete` });
    expect(patchRequest.request.body).toBeNull();
    patchRequest.flush(null, { status: 204, statusText: 'No Content' });

    const remove = api.delete('/routes/1');
    http.expectOne({ method: 'DELETE', url: `${BASE}/routes/1` }).flush({});

    await Promise.all([post, put, patch, remove]);
  });

  it('no añade cabecera de autorización mientras no hay token', async () => {
    const promise = api.get('/routes');
    const request = http.expectOne(`${BASE}/routes`);
    expect(request.request.headers.has('Authorization')).toBeFalse();
    request.flush([]);
    await promise;
  });

  it('rechaza con un ApiError de validación y marca la API como conectada', async () => {
    const promise = api.post('/routes', {});
    http.expectOne(`${BASE}/routes`).flush(
      { statusCode: 400, message: 'Validation failed', details: [{ field: 'title', message: 'title is required' }] },
      { status: 400, statusText: 'Bad Request' },
    );

    const error = await rejection(promise);
    expect(error).toBeInstanceOf(ApiError);
    expect((error as ApiError).type).toBe('validation');
    expect((error as ApiError).fieldErrors).toEqual({ title: 'Este campo es obligatorio.' });
    expect(status.status()).toBe('online');
  });

  it('rechaza con un ApiError de servidor ante un 500', async () => {
    const promise = api.get('/routes');
    http.expectOne(`${BASE}/routes`).flush(
      { message: 'Internal server error' },
      { status: 500, statusText: 'Internal Server Error' },
    );
    expect(((await rejection(promise)) as ApiError).type).toBe('server');
  });

  it('rechaza con un ApiError de red y marca la API como caída', async () => {
    const promise = api.get('/routes');
    http.expectOne(`${BASE}/routes`).error(new ProgressEvent('error'));

    expect(((await rejection(promise)) as ApiError).type).toBe('network');
    expect(status.status()).toBe('offline');
  });

  it('corta la petición al pasar el tiempo de espera', async () => {
    jasmine.clock().install();
    try {
      const promise = api.get('/routes', { context: new HttpContext().set(REQUEST_TIMEOUT, 50) });
      const request = http.expectOne(`${BASE}/routes`);

      jasmine.clock().tick(51);

      expect(((await rejection(promise)) as ApiError).type).toBe('timeout');
      expect(request.cancelled).toBeTrue();
    } finally {
      jasmine.clock().uninstall();
    }
  });
});
