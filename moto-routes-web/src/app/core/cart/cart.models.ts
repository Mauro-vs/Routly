import { ShopImage } from '../api/shop.models';

/*
 * Lo que devuelve /api/cart (el contrato está en la etiqueta Cart de Swagger). En Routly se compran
 * plazas de salidas: el producto es la experiencia y la variante (departureId) es la salida.
 */

/** Los mismos topes que la API (models/cart.model.js): plazas por salida y salidas por carrito. */
export const CART_LIMITS = Object.freeze({ quantityMax: 10, itemsMax: 20 });

/**
 * Cómo está una línea al leer el carrito (lo calcula la API):
 *   ok               se puede comprar tal cual
 *   price_changed    la salida ha cambiado de precio (price es el nuevo, previousPrice el de antes)
 *   not_enough_seats pide más plazas que las libres (stock)
 *   unavailable      la salida ya no se puede reservar
 * Las dos últimas no cuentan en los totales.
 */
export type CartItemStatus = 'ok' | 'price_changed' | 'not_enough_seats' | 'unavailable';

export interface CartItem {
  _id: string;
  departureId: string;
  experienceId: string;
  /** Plazas */
  quantity: number;
  /** Euros por persona */
  price: number;
  /** Solo cuando el precio acaba de cambiar */
  previousPrice?: number;
  subtotal: number;
  /** Plazas libres de la salida ahora mismo */
  stock: number;
  status: CartItemStatus;
  /** null si la salida se ha eliminado */
  departure: { _id: string; slug: string; sku: string; startAt: string; endAt: string } | null;
  experience: { _id: string; slug: string; title: string; coverImage: ShopImage | null; hostName: string | null } | null;
}

export interface Cart {
  /** null mientras el usuario no ha añadido nada nunca */
  _id: string | null;
  items: CartItem[];
  /** Plazas que cuentan */
  totalItems: number;
  /** Euros, solo de las líneas que cuentan */
  total: number;
  currency: 'EUR';
  updatedAt: string | null;
}

export interface AddToCart {
  departureId: string;
  quantity: number;
}

export const EMPTY_CART: Cart = Object.freeze({ _id: null, items: [], totalItems: 0, total: 0, currency: 'EUR', updatedAt: null }) as Cart;

/** Las líneas que se pueden comprar: las que cuentan en los totales. */
export const countsInTotal = (item: CartItem): boolean => item.status === 'ok' || item.status === 'price_changed';
