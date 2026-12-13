import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';
import { ActivatedRoute, Router, convertToParamMap, provideRouter } from '@angular/router';

import { ErrorHandlerService } from '../../../../core/services/error-handler.service';
import { NotificationService } from '../../../../core/services/notification.service';
import { SalesService } from '../../services/sales.service';
import { sale, stats } from '../../testing';
import { SalesListComponent, periodRange } from './sales-list.component';

describe('SalesListComponent', () => {
  let fixture: ComponentFixture<SalesListComponent>;
  let service: jasmine.SpyObj<SalesService>;
  const el = () => fixture.nativeElement as HTMLElement;

  async function render(query: Record<string, string> = {}): Promise<void> {
    TestBed.overrideProvider(ActivatedRoute, { useValue: { snapshot: { queryParamMap: convertToParamMap(query) } } });
    fixture = TestBed.createComponent(SalesListComponent);
    fixture.detectChanges();
    await fixture.whenStable();
    // La carga son promesas del store: un turno más para que lleguen
    await new Promise((resolve) => setTimeout(resolve));
    fixture.detectChanges();
  }

  beforeEach(() => {
    service = jasmine.createSpyObj<SalesService>('SalesService', ['list', 'stats', 'exportCsv']);
    service.list.and.resolveTo({ items: [sale(), sale({ _id: 'o2', code: 'RTL-ORD-261211-ZZZZZ', state: 'expired', paidAt: null })], total: 2 });
    service.stats.and.resolveTo(stats());
    TestBed.configureTestingModule({
      imports: [SalesListComponent],
      providers: [
        provideZonelessChangeDetection(),
        provideRouter([]),
        { provide: SalesService, useValue: service },
        { provide: ErrorHandlerService, useValue: jasmine.createSpyObj('ErrorHandlerService', ['handle']) },
        { provide: NotificationService, useValue: jasmine.createSpyObj('NotificationService', ['success']) },
      ],
    });
  });

  it('las cifras del periodo y las ventas con su enlace al detalle', async () => {
    await render();
    const figures = el().querySelector('ui-stat-strip')?.textContent ?? '';
    expect(figures).toContain('540,00');
    expect(figures).toContain('450,00');
    const links = Array.from(el().querySelectorAll<HTMLAnchorElement>('a.code'));
    expect(links.map((link) => link.textContent?.trim())).toEqual(['RTL-ORD-261210-AB12C', 'RTL-ORD-261211-ZZZZZ']);
    expect(links[0].getAttribute('href')).toBe('/sales/o1');
    expect(el().textContent).toContain('Caducado');
  });

  it('lee los filtros de la URL (estado, buscar, desde, hasta y página)', async () => {
    await render({ estado: 'refunded', buscar: 'marta', desde: '2026-12-01', hasta: '2026-12-31', pagina: '2' });
    expect(service.list).toHaveBeenCalledWith({ state: 'refunded', q: 'marta', from: '2026-12-01', to: '2026-12-31' }, 2, 20);
    expect(service.stats).toHaveBeenCalledWith(jasmine.objectContaining({ from: '2026-12-01', to: '2026-12-31' }));
  });

  it('un estado que no existe en la URL se ignora', async () => {
    await render({ estado: 'otro' });
    expect(service.list).toHaveBeenCalledWith(jasmine.objectContaining({ state: '' }), 1, 20);
  });

  it('elegir estado vuelve a pedir y lo deja en la URL', async () => {
    await render();
    const navigate = spyOn(TestBed.inject(Router), 'navigate').and.resolveTo(true);
    const select = el().querySelector<HTMLSelectElement>('select[name="estado"]')!;
    select.value = 'paid';
    select.dispatchEvent(new Event('change'));
    await fixture.whenStable();
    expect(service.list).toHaveBeenCalledWith(jasmine.objectContaining({ state: 'paid' }), 1, 20);
    expect(navigate).toHaveBeenCalledWith([], jasmine.objectContaining({ queryParams: jasmine.objectContaining({ estado: 'paid' }) }));
  });

  it('sin ventas y sin filtros, el aviso de que todavía no hay', async () => {
    service.list.and.resolveTo({ items: [], total: 0 });
    await render();
    expect(el().textContent).toContain('Todavía no hay ventas');
  });

  it('el CSV con los filtros de ahora', async () => {
    service.exportCsv.and.resolveTo({ blob: new Blob(['x']), filename: 'ventas.csv' });
    spyOn(URL, 'createObjectURL').and.returnValue('blob:x');
    spyOn(HTMLAnchorElement.prototype, 'click');
    await render({ estado: 'paid' });
    el().querySelector<HTMLButtonElement>('ui-page-header button')!.click();
    await fixture.whenStable();
    expect(service.exportCsv).toHaveBeenCalledWith(jasmine.objectContaining({ state: 'paid' }));
  });

  it('periodRange: este mes y este año hasta hoy', () => {
    const today = new Date(2026, 11, 13);
    expect(periodRange('month', today)).toEqual({ from: '2026-12-01', to: '2026-12-13' });
    expect(periodRange('year', today)).toEqual({ from: '2026-01-01', to: '2026-12-13' });
    expect(periodRange('all', today)).toEqual({ from: '', to: '' });
  });
});
