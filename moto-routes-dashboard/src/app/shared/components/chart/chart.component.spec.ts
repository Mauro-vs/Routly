import { provideZonelessChangeDetection } from '@angular/core';
import { ComponentFixture, TestBed } from '@angular/core/testing';

import { barPath, niceScale } from './chart-scale';
import { ChartComponent, ChartPoint } from './chart.component';

const MONTHS: ChartPoint[] = [
  { label: 'oct', fullLabel: 'octubre de 2026', value: 120 },
  { label: 'nov', fullLabel: 'noviembre de 2026', value: 480 },
  { label: 'dic', fullLabel: 'diciembre de 2026', value: 240 },
];

describe('niceScale', () => {
  it('cifras redondas que cubren el máximo', () => {
    expect(niceScale(480)).toEqual({ max: 600, ticks: [0, 200, 400, 600] });
    expect(niceScale(100).ticks).toEqual([0, 25, 50, 75, 100]);
    expect(niceScale(0.3).ticks).toEqual([0, 0.1, 0.2, 0.3]);
  });

  it('sin nada que medir, solo el cero', () => {
    expect(niceScale(0)).toEqual({ max: 1, ticks: [0] });
    expect(niceScale(Number.NaN)).toEqual({ max: 1, ticks: [0] });
  });

  it('una barra a cero no se dibuja', () => {
    expect(barPath(0, 100, 20, 0)).toBe('');
    expect(barPath(0, 90, 20, 10)).toContain('M0 100');
  });
});

describe('ChartComponent', () => {
  let fixture: ComponentFixture<ChartComponent>;

  async function render(inputs: Record<string, unknown>): Promise<HTMLElement> {
    TestBed.configureTestingModule({ providers: [provideZonelessChangeDetection()] });
    fixture = TestBed.createComponent(ChartComponent);
    fixture.componentRef.setInput('label', 'Ventas por mes');
    for (const [name, value] of Object.entries(inputs)) fixture.componentRef.setInput(name, value);
    await fixture.whenStable();
    return fixture.nativeElement;
  }

  const text = (element: Element | null | undefined): string => element?.textContent?.replace(/\s+/g, ' ').trim() ?? '';

  it('es una imagen con su resumen, y los datos van en una tabla para el lector de pantalla', async () => {
    const element = await render({ data: MONTHS });
    const svg = element.querySelector('svg')!;

    expect(svg.getAttribute('role')).toBe('img');
    expect(svg.getAttribute('aria-label')).toContain('El valor más alto, 480, en noviembre de 2026.');
    const rows = Array.from(element.querySelectorAll('tbody tr')).map(text);
    expect(rows).toEqual(['octubre de 2026120', 'noviembre de 2026480', 'diciembre de 2026240']);
    expect(element.querySelectorAll('.bar').length).toBe(3);
  });

  it('sin datos lo dice, sin dibujo ni tabla', async () => {
    const element = await render({ data: [], emptyText: 'Sin ventas.' });
    expect(text(element)).toBe('Sin ventas.');
    expect(element.querySelector('svg, table')).toBeNull();
  });

  it('con un solo dato: un punto y un resumen que no habla de rangos', async () => {
    const element = await render({ data: [MONTHS[0]], kind: 'line' });
    expect(element.querySelector('svg')?.getAttribute('aria-label')).toBe('Ventas por mes: octubre de 2026, 120.');
    expect(Number(element.querySelector('.dot')?.getAttribute('cx'))).toBeGreaterThan(0);
  });

  it('con el teclado, las flechas mueven el globo y Escape lo cierra', async () => {
    const element = await render({ data: MONTHS });
    const svg = element.querySelector('svg')!;
    const press = async (key: string): Promise<void> => {
      svg.dispatchEvent(new KeyboardEvent('keydown', { key }));
      await fixture.whenStable();
    };

    svg.dispatchEvent(new FocusEvent('focus'));
    await fixture.whenStable();
    expect(text(element.querySelector('.tip'))).toContain('diciembre de 2026');
    await press('ArrowLeft');
    expect(text(element.querySelector('.tip'))).toContain('480');
    await press('Home');
    await press('ArrowLeft');
    expect(text(element.querySelector('.tip'))).toContain('octubre de 2026');
    await press('Escape');
    expect(element.querySelector('.tip')).toBeNull();
  });

  it('compacta no lleva eje ni recibe el foco', async () => {
    const element = await render({ data: MONTHS, kind: 'line', compact: true });
    expect(element.querySelector('.tick')).toBeNull();
    expect(element.querySelector('svg')?.hasAttribute('tabindex')).toBeFalse();
  });
});
