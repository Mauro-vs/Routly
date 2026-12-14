import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../environments/environment';
import { Experience } from '../models/experience.model';
import { Route } from '../models/route.model';
import { ORDER_STATES, Sale } from '../models/sale.model';
import { User } from '../models/user.model';
import { ApiService } from './api.service';

/** Un resultado del buscador: adónde lleva y qué se enseña. */
export interface SearchHit {
  id: string;
  title: string;
  detail: string;
  path: string[];
  /** La foto, en las rutas y las experiencias. */
  photo?: string | null;
}

export type SearchGroupId = 'routes' | 'experiences' | 'users' | 'sales';

export interface SearchGroup {
  id: SearchGroupId;
  hits: SearchHit[];
  /** Esta sección no ha respondido; las demás, sí. */
  failed: boolean;
}

/** Cuántos de cada sección. */
const LIMIT = 4;

/**
 * El buscador del panel: pregunta a la vez a los listados de rutas, experiencias, usuarios y ventas,
 * con su misma búsqueda (`q`). Si uno falla, los demás se enseñan igual.
 */
@Injectable({ providedIn: 'root' })
export class GlobalSearchService {
  private readonly api = inject(ApiService);

  search(q: string): Promise<SearchGroup[]> {
    return Promise.all([
      this.group('routes', this.list<Route>('/routes', q, ({ _id, title, slug, distance, coverImage }) => ({
        id: _id, title, detail: `${distance} km`, path: ['/routes', slug], photo: coverImage?.url ?? null,
      }))),
      this.group('experiences', this.list<Experience>('/experiences', q, ({ _id, title, slug, host, coverImage }) => ({
        id: _id, title, detail: host?.name ?? 'Sin anfitrión', path: ['/experiences', slug], photo: coverImage?.url ?? null,
      }))),
      this.group('users', this.list<User>('/users', q, ({ _id, name, email, slug }) => ({
        id: _id, title: name, detail: email, path: ['/users', slug],
      }))),
      this.group('sales', this.sales(q)),
    ]);
  }

  private async group(id: SearchGroupId, request: Promise<SearchHit[]>): Promise<SearchGroup> {
    return request.then(
      (hits) => ({ id, hits, failed: false }),
      () => ({ id, hits: [], failed: true }),
    );
  }

  private async list<T>(path: string, q: string, toHit: (item: T) => SearchHit): Promise<SearchHit[]> {
    const page = await firstValueFrom(this.api.getList<T>(path, { q, page: 1, limit: LIMIT }));
    return page.items.map(toHit);
  }

  private async sales(q: string): Promise<SearchHit[]> {
    const { data } = await this.api.get<{ data: Sale[] }>(`${environment.paymentsUrl}/admin/orders`, {
      params: { q, page: 1, limit: LIMIT },
    });
    return data.map(({ _id, code, buyer, state }) => ({
      id: _id, title: code, detail: `${buyer.name} · ${ORDER_STATES[state].label}`, path: ['/sales', _id],
    }));
  }
}
