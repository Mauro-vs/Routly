import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';
import { provideRouter } from '@angular/router';

import { Review } from '../../../../core/models/review.model';
import { Sale } from '../../../../core/models/sale.model';
import { DashboardActivityComponent } from './dashboard-activity.component';

const SALE = {
  _id: 'o1',
  code: 'RTL-ORD-1',
  state: 'paid',
  buyer: { name: 'Marta Ruiz' },
  totalCents: 18000,
  createdAt: '2026-12-14T08:00:00.000Z',
  items: [{ experienceTitle: 'Pirineo en moto' }, { experienceTitle: 'Sa Calobra' }],
} as Sale;

const REVIEW = {
  _id: 'v1',
  isActive: false,
  rating: 4,
  target: { name: 'Pirineo en moto' },
  user: null,
  createdAt: '2026-12-13T10:00:00.000Z',
} as Review;

describe('DashboardActivityComponent', () => {
  async function render(orders: unknown, reviews: unknown): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection(), provideRouter([])] });
    const fixture = TestBed.createComponent(DashboardActivityComponent);
    fixture.componentRef.setInput('orders', orders);
    fixture.componentRef.setInput('reviews', reviews);
    fixture.componentRef.setInput('loadedAt', new Date('2026-12-14T10:00:00.000Z'));
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  it('los pedidos y las opiniones, con su enlace al detalle', async () => {
    const element = await render({ status: 'ready', data: [SALE] }, { status: 'ready', data: { items: [REVIEW], total: 1 } });
    const [orders, reviews] = Array.from(element.querySelectorAll('.feed'));
    expect(orders!.querySelector('a')?.getAttribute('href')).toBe('/sales/o1');
    expect(orders!.textContent).toContain('Pirineo en moto y 1 más');
    expect(orders!.textContent).toContain('Pagado');
    expect(reviews!.querySelector('a')?.getAttribute('href')).toBe('/reviews/v1');
    expect(reviews!.textContent).toContain('Cuenta eliminada');
    expect(reviews!.textContent).toContain('Sobre Pirineo en moto · Oculta');
  });

  it('si pagos falla, solo falta su bloque', async () => {
    const element = await render({ status: 'error', data: null }, { status: 'ready', data: { items: [], total: 0 } });
    expect(element.textContent).toContain('El servicio de pagos no responde.');
    expect(element.textContent).toContain('Todavía no hay opiniones.');
  });
});
