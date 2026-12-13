import { HttpClient, HttpContext } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { Observable, firstValueFrom, map } from 'rxjs';

import { environment } from '../../../environments/environment';
import { ListPage } from '../models/list-query.model';

/** Parámetros de consulta admitidos en la URL. */
export type QueryParams = Record<string, string | number | boolean>;

interface RequestOptions {
  params?: QueryParams;
  /** Datos para los interceptores, por ejemplo REQUEST_TIMEOUT. */
  context?: HttpContext;
}

/**
 * Única puerta de salida hacia la API. Los servicios de cada feature la usan en vez
 * de HttpClient, así la URL base, el tiempo de espera y el formato de los errores se
 * resuelven en un solo sitio.
 *
 * Devuelve promesas para consumirlas con async/await. Cuando una petición falla, la
 * promesa se rechaza con un ApiError (lo construye el errorInterceptor).
 *
 * Nota: la API admite GET, POST, PATCH y DELETE por CORS. DELETE solo lo usa quitar una
 * foto de una opinión (el borrado normal va por PATCH). `put` está por si un endpoint futuro
 * lo necesita.
 */
@Injectable({ providedIn: 'root' })
export class ApiService {
  private readonly http = inject(HttpClient);
  private readonly baseUrl = environment.apiUrl;

  get<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return firstValueFrom(this.http.get<T>(this.url(path), options));
  }

  /**
   * Una página de un listado: el cuerpo es el array de siempre y el total va en la cabecera
   * `X-Total-Count`. Es un Observable para poder cancelarla: al darse de baja, HttpClient
   * aborta la petición (el buscador lo hace con cada letra nueva).
   */
  getList<T>(path: string, params: QueryParams): Observable<ListPage<T>> {
    return this.http.get<T[]>(this.url(path), { params, observe: 'response' }).pipe(
      map((response) => {
        const items = response.body ?? [];
        // Sin la cabecera (una API que no pagina), el total es lo que ha llegado
        const header = response.headers.get('X-Total-Count');
        return { items, total: header === null ? items.length : Number(header) };
      }),
    );
  }

  post<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
    return firstValueFrom(this.http.post<T>(this.url(path), body, options));
  }

  put<T>(path: string, body: unknown, options: RequestOptions = {}): Promise<T> {
    return firstValueFrom(this.http.put<T>(this.url(path), body, options));
  }

  patch<T>(path: string, body: unknown = null, options: RequestOptions = {}): Promise<T> {
    return firstValueFrom(this.http.patch<T>(this.url(path), body, options));
  }

  delete<T>(path: string, options: RequestOptions = {}): Promise<T> {
    return firstValueFrom(this.http.delete<T>(this.url(path), options));
  }

  /**
   * Un archivo para descargar (el CSV de las ventas): el contenido y el nombre que manda el
   * servidor en Content-Disposition.
   */
  async download(path: string, params: QueryParams = {}): Promise<{ blob: Blob; filename: string | null }> {
    const response = await firstValueFrom(
      this.http.get(this.url(path), { params, observe: 'response', responseType: 'blob' }),
    );
    const disposition = response.headers.get('Content-Disposition') ?? '';
    const filename = /filename="?([^";]+)"?/.exec(disposition)?.[1] ?? null;
    return { blob: response.body ?? new Blob(), filename };
  }

  /**
   * Las rutas relativas cuelgan de `apiUrl`. Una URL completa, o una del servicio de auth
   * (`authUrl`, la usa AuthService) o del de pagos (`paymentsUrl`), se respeta tal cual.
   */
  private url(path: string): string {
    if (/^https?:\/\//.test(path)) return path;
    if ([environment.authUrl, environment.paymentsUrl].some((base) => path.startsWith(`${base}/`))) return path;
    return `${this.baseUrl}${path}`;
  }
}
