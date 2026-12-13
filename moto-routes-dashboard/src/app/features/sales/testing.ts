import { Sale, SaleDetail, SaleTicket, SalesStats } from '../../core/models/sale.model';

/** Datos de ejemplo de las ventas para los specs */
export function sale(overrides: Partial<Sale> = {}): Sale {
  return {
    _id: 'o1',
    code: 'RTL-ORD-261210-AB12C',
    state: 'paid',
    buyer: { name: 'Marta Ruiz', email: 'marta@routly.dev' },
    totalCents: 18000,
    totalItems: 2,
    currency: 'EUR',
    expiresAt: '2026-12-10T10:15:00.000Z',
    paidAt: '2026-12-10T10:05:00.000Z',
    expiredAt: null,
    cancelledAt: null,
    refundedCents: 0,
    createdAt: '2026-12-10T10:00:00.000Z',
    items: [
      {
        _id: 'i1',
        departureId: 'd1',
        experienceId: 'e1',
        seats: 2,
        unitPriceCents: 9000,
        subtotalCents: 18000,
        experienceTitle: 'Pirineo en moto',
        experienceSlug: 'pirineo-en-moto',
        departureSku: 'RTL-DEP-261220-7QX2M',
        startAt: '2026-12-20T07:00:00.000Z',
        endAt: '2026-12-20T15:00:00.000Z',
      },
    ],
    payment: { state: 'paid', amountCents: 18000, lastError: null, paidAt: '2026-12-10T10:05:00.000Z', refunds: [] },
    ...overrides,
  };
}

export function ticket(overrides: Partial<SaleTicket> = {}): SaleTicket {
  return {
    _id: 't1',
    code: 'RTL-TKT-261210-AAAAA',
    state: 'valid',
    orderItemId: 'i1',
    departureId: 'd1',
    startAt: '2026-12-20T07:00:00.000Z',
    endAt: '2026-12-20T15:00:00.000Z',
    priceCents: 9000,
    holder: { fullName: 'Marta Ruiz', email: 'marta@routly.dev', isBuyer: true, documentType: 'dni', documentLast4: '678Z' },
    checkedInAt: null,
    checkInMethod: null,
    noShowAt: null,
    ...overrides,
  };
}

export function saleDetail(overrides: Partial<SaleDetail> = {}): SaleDetail {
  return {
    ...sale(),
    userId: 'u1',
    tickets: [
      ticket(),
      ticket({ _id: 't2', code: 'RTL-TKT-261210-BBBBB', holder: { fullName: 'Luis Pardo', email: 'luis@routly.dev', isBuyer: false, documentType: 'nie', documentLast4: '567L' } }),
    ],
    timeline: [
      { type: 'created', at: '2026-12-10T10:00:00.000Z', amountCents: 18000 },
      { type: 'paid', at: '2026-12-10T10:05:00.000Z', amountCents: 18000 },
    ],
    ...overrides,
  };
}

export function stats(overrides: Partial<SalesStats> = {}): SalesStats {
  return {
    from: null,
    to: null,
    orders: 3,
    tickets: 6,
    grossCents: 54000,
    refundedCents: 9000,
    netCents: 45000,
    averageCents: 18000,
    refundedOrders: 1,
    byState: { pending: 1, paid: 2, refunded: 1, expired: 0, cancelled: 0 },
    byDay: [
      { date: '2026-12-09', orders: 1, grossCents: 18000, refundedCents: 0, netCents: 18000 },
      { date: '2026-12-10', orders: 2, grossCents: 36000, refundedCents: 9000, netCents: 27000 },
    ],
    ...overrides,
  };
}
