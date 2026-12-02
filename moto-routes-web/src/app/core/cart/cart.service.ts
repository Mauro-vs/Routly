import { Injectable, inject } from '@angular/core';

import { ApiService, CART_URL } from '../api/api.service';
import { AddToCart, Cart } from './cart.models';

/**
 * Las cinco llamadas del carrito (/api/cart), y nada más: sin estado. Las usa CartStore; un
 * componente nunca llama aquí.
 *
 * Van por ApiService (HttpClient), así el authInterceptor manda las cookies de la sesión y renueva
 * el token si ha caducado. La API responde { data } con el carrito entero ya recalculado: aquí se
 * desenvuelve y el store solo lo sustituye. Los errores se dejan tal cual (HttpErrorResponse): los
 * traduce el store.
 */
@Injectable({ providedIn: 'root' })
export class CartService {
  private readonly api = inject(ApiService);

  /** Mi carrito. signal: la del AbortController del store */
  async find(signal?: AbortSignal): Promise<Cart> {
    return (await this.api.get<{ data: Cart }>(CART_URL, {}, { signal })).data;
  }

  /**
   * idempotencyKey: un UUID v4 por intención del cliente (lo pone CartStore). Si la misma petición
   * llega dos veces a la API, solo suma una vez y la segunda respuesta es la guardada.
   */
  async add(input: AddToCart, idempotencyKey: string): Promise<Cart> {
    const headers = { 'Idempotency-Key': idempotencyKey };
    return (await this.api.post<{ data: Cart }>(`${CART_URL}/items`, input, { headers })).data;
  }

  async setQuantity(itemId: string, quantity: number): Promise<Cart> {
    return (await this.api.patch<{ data: Cart }>(`${CART_URL}/items/${itemId}`, { quantity })).data;
  }

  async remove(itemId: string): Promise<Cart> {
    return (await this.api.delete<{ data: Cart }>(`${CART_URL}/items/${itemId}`)).data;
  }

  async clear(): Promise<Cart> {
    return (await this.api.delete<{ data: Cart }>(CART_URL)).data;
  }
}
