import { HttpClient, HttpParams } from '@angular/common/http';
import { Injectable, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';

import { environment } from '../../../../environments/environment';
import { ListPage } from '../../../core/models/list-query.model';
import { RefundInput, Sale, SaleDetail, SalesFilters, SalesStats } from '../../../core/models/sale.model';
import { ApiService, QueryParams } from '../../../core/services/api.service';

const ADMIN = `${environment.paymentsUrl}/admin/orders`;

/** Solo los filtros con valor: el servicio de pagos rechaza un `state` vacío */
export function filterParams(filters: Partial<SalesFilters>): QueryParams {
  const params: QueryParams = {};
  for (const [key, value] of Object.entries(filters)) if (value) params[key] = value;
  return params;
}

/**
 * Las ventas del servicio de pagos (/payments/admin/orders), solo para el admin. Responde
 * { data }: aquí se desenvuelve. El listado trae el total en X-Total-Count.
 */
@Injectable({ providedIn: 'root' })
export class SalesService {
  private readonly api = inject(ApiService);
  private readonly http = inject(HttpClient);

  async list(filters: Partial<SalesFilters>, page: number, limit: number): Promise<ListPage<Sale>> {
    const params = new HttpParams({ fromObject: { ...filterParams(filters), page, limit } });
    const response = await firstValueFrom(this.http.get<{ data: Sale[] }>(ADMIN, { params, observe: 'response' }));
    const items = response.body?.data ?? [];
    const header = response.headers.get('X-Total-Count');
    return { items, total: header === null ? items.length : Number(header) };
  }

  async stats(filters: Pick<SalesFilters, 'from' | 'to'>): Promise<SalesStats> {
    return (await this.api.get<{ data: SalesStats }>(`${ADMIN}/stats`, { params: filterParams(filters) })).data;
  }

  async detail(id: string): Promise<SaleDetail> {
    return (await this.api.get<{ data: SaleDetail }>(`${ADMIN}/${id}`)).data;
  }

  /** Reembolsa unas entradas (o todas las válidas) con su motivo. Devuelve el pedido actualizado */
  async refund(id: string, input: RefundInput): Promise<Sale> {
    return (await this.api.post<{ data: Sale }>(`${ADMIN}/${id}/refund`, input)).data;
  }

  /** El CSV con los mismos filtros que el listado */
  exportCsv(filters: Partial<SalesFilters>): Promise<{ blob: Blob; filename: string | null }> {
    return this.api.download(`${ADMIN}.csv`, filterParams(filters));
  }
}
