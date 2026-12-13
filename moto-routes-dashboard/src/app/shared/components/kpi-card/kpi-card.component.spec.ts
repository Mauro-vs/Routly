import { provideZonelessChangeDetection } from '@angular/core';
import { TestBed } from '@angular/core/testing';

import { Kpi, KpiCardComponent } from './kpi-card.component';

const KPI: Kpi = {
  label: 'Entradas vendidas',
  value: '24',
  note: '+20 % frente a los mismos días de noviembre',
  tone: 'up',
  trend: [
    { label: 'nov', value: 20 },
    { label: 'dic', value: 24 },
  ],
};

describe('KpiCardComponent', () => {
  async function render(kpi: Kpi | null): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    const fixture = TestBed.createComponent(KpiCardComponent);
    fixture.componentRef.setInput('kpi', kpi);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  it('la cifra, la variación con su signo y la minigráfica', async () => {
    const element = await render(KPI);
    expect(element.querySelector('.kpi__value')?.textContent?.trim()).toBe('24');
    const delta = element.querySelector('.kpi__delta')!;
    expect(delta.textContent).toContain('+20 %');
    expect(delta.classList).toContain('kpi__delta--up');
    expect(element.querySelector('ui-chart svg')?.getAttribute('aria-label')).toContain('Entradas vendidas, mes a mes');
  });

  it('sin dato: un guion, sin unidad, y el motivo', async () => {
    const element = await render({ ...KPI, value: null, unit: '%', note: 'Sin datos de pagos', tone: 'flat', trend: [] });
    expect(element.querySelector('.kpi__value')?.textContent?.trim()).toBe('–');
    expect(element.querySelector('.kpi__delta')?.className).toBe('kpi__delta');
    expect(element.querySelector('ui-chart')).toBeNull();
  });

  it('con un solo mes no hay minigráfica', async () => {
    expect((await render({ ...KPI, trend: [KPI.trend[0]!] })).querySelector('ui-chart')).toBeNull();
  });

  it('mientras carga, su hueco', async () => {
    expect((await render(null)).querySelector('ui-skeleton')).not.toBeNull();
  });
});
