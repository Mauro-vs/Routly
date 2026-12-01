import { Cart, CartItem } from '../cart.models';

/** Una línea del carrito como la manda la API, con lo que haga falta cambiado. */
export function cartItem(id: string, overrides: Partial<CartItem> = {}): CartItem {
  return {
    _id: id,
    departureId: `dep-${id}`,
    experienceId: 'exp-1',
    quantity: 1,
    price: 120,
    subtotal: 120 * (overrides.quantity ?? 1),
    stock: 6,
    status: 'ok',
    departure: { _id: `dep-${id}`, slug: `pirineo-2026-12-13-${id}`, sku: 'RTL-DEP-261108-7QX2M', startAt: '2026-12-13T07:00:00.000Z', endAt: '2026-12-13T15:00:00.000Z' },
    experience: { _id: 'exp-1', slug: 'pirineo-en-moto', title: 'Pirineo en moto', coverImage: null, hostName: 'Ana Rutas' },
    ...overrides,
  };
}

/** Un carrito con esas líneas; los totales, de las que cuentan (como la API). */
export function cart(items: CartItem[] = [], overrides: Partial<Cart> = {}): Cart {
  const counted = items.filter((item) => item.status === 'ok' || item.status === 'price_changed');
  return {
    _id: 'cart-1',
    items,
    totalItems: counted.reduce((sum, item) => sum + item.quantity, 0),
    total: counted.reduce((sum, item) => sum + item.subtotal, 0),
    currency: 'EUR',
    updatedAt: '2026-12-01T10:00:00.000Z',
    ...overrides,
  };
}
