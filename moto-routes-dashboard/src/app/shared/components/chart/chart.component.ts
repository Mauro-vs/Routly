import {
  ChangeDetectionStrategy,
  Component,
  DestroyRef,
  ElementRef,
  afterNextRender,
  booleanAttribute,
  computed,
  inject,
  input,
  signal,
} from '@angular/core';

import { formatNumber } from '../../utils/format';
import { barPath, niceScale } from './chart-scale';

export interface ChartPoint {
  /** Lo que se escribe en el eje: "dic". */
  label: string;
  /** El nombre entero, para el globo y la tabla: "diciembre de 2026". */
  fullLabel?: string;
  value: number;
}

/** Ancho máximo de una barra: lo que sobra de su hueco es aire. */
const BAR_MAX = 28;
/** Lo que ocupa una cifra del eje, a 12 px. */
const CHAR_WIDTH = 6.8;

/**
 * Gráfica de una sola serie en SVG, sin librerías: barras o línea. Se dibuja al ancho que tiene, así
 * que las letras y las esquinas no se deforman.
 *
 * El dibujo es una imagen con su resumen (`role="img"`) y los datos van además en una tabla que solo
 * ve el lector de pantalla. Cada valor se ve en un globo al pasar el ratón o, con el foco en la
 * gráfica, con las flechas. Con `compact` es una minigráfica: sin ejes ni globo.
 *
 *   <ui-chart label="Ventas por mes" [data]="meses()" [format]="euros" columnLabel="Mes" />
 */
@Component({
  selector: 'ui-chart',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './chart.component.html',
  styleUrl: './chart.component.css',
})
export class ChartComponent {
  readonly data = input.required<readonly ChartPoint[]>();
  /** Qué enseña: el nombre de la imagen y el título de la tabla. */
  readonly label = input.required<string>();
  readonly kind = input<'bar' | 'line'>('bar');
  readonly compact = input(false, { transform: booleanAttribute });
  readonly height = input(220);
  /** Cómo se escribe un valor. */
  readonly format = input<(value: number) => string>(formatNumber);
  readonly columnLabel = input('Periodo');
  readonly valueLabel = input('Valor');
  readonly emptyText = input('Todavía no hay datos.');

  private readonly width = signal(320);
  /** El punto con el globo abierto. */
  protected readonly active = signal<number | null>(null);

  private readonly scale = computed(() => {
    const max = Math.max(0, ...this.data().map((point) => point.value));
    // La minigráfica no lleva eje: aprovecha toda la altura
    return this.compact() ? { max: max || 1, ticks: [] } : niceScale(max);
  });

  protected readonly box = computed(() => {
    const compact = this.compact();
    const widest = Math.max(0, ...this.scale().ticks.map((tick) => this.format()(tick).length));
    const left = compact ? 5 : Math.ceil(widest * CHAR_WIDTH) + 12;
    const top = compact ? 5 : 22;
    const width = Math.max(this.width(), left + 40);
    return { width, height: this.height(), left, top, right: width - (compact ? 5 : 2), bottom: this.height() - (compact ? 5 : 26) };
  });

  protected readonly ticks = computed(() =>
    this.scale().ticks.map((value) => ({ value, text: this.format()(value), y: this.y(value) })),
  );

  protected readonly marks = computed(() => {
    const { left, right, bottom } = this.box();
    const points = this.data();
    const slot = (right - left) / Math.max(points.length, 1);
    const bar = Math.min(BAR_MAX, slot * 0.6);
    const max = Math.max(0, ...points.map((point) => point.value));
    // Si los nombres no caben todos, uno de cada tantos, contando desde el último
    const widest = Math.max(0, ...points.map((point) => point.label.length)) * CHAR_WIDTH + 8;
    const every = Math.max(1, Math.ceil(widest / slot));
    const peak = points.findIndex((point) => point.value === max && max > 0);

    return points.map((point, index) => {
      // La línea de una minigráfica va de borde a borde; lo demás, cada punto en el centro de su hueco
      const x =
        this.compact() && this.kind() === 'line' && points.length > 1
          ? left + ((right - left) * index) / (points.length - 1)
          : left + slot * (index + 0.5);
      const y = this.y(point.value);
      return {
        ...point,
        x,
        y,
        slotX: left + slot * index,
        slotWidth: slot,
        path: barPath(x - bar / 2, y, bar, bottom - y, Math.min(4, bar / 2)),
        text: this.format()(point.value),
        named: (points.length - 1 - index) % every === 0,
        // Solo el mayor y el último llevan la cifra encima: el resto, en el eje y en el globo
        direct: !this.compact() && point.value > 0 && (index === peak || index === points.length - 1),
      };
    });
  });

  protected readonly line = computed(() => this.marks().map(({ x, y }, index) => `${index ? 'L' : 'M'}${x} ${y}`).join(''));
  protected readonly last = computed(() => this.marks().at(-1) ?? null);
  protected readonly tip = computed(() => {
    const index = this.active();
    return index === null ? null : (this.marks()[index] ?? null);
  });

  /** Lo que se oye: qué es, de cuándo a cuándo y el mayor. Los datos, uno a uno, están en la tabla. */
  protected readonly summary = computed(() => {
    const points = this.data();
    if (points.length === 0) return this.label();
    const name = (point: ChartPoint): string => point.fullLabel ?? point.label;
    const peak = points.reduce((best, point) => (point.value > best.value ? point : best));
    if (points.length === 1) return `${this.label()}: ${name(peak)}, ${this.format()(peak.value)}.`;
    return `${this.label()}, de ${name(points[0]!)} a ${name(points.at(-1)!)}. El valor más alto, ${this.format()(peak.value)}, en ${name(peak)}.`;
  });

  constructor() {
    const host = inject<ElementRef<HTMLElement>>(ElementRef).nativeElement;
    const destroyRef = inject(DestroyRef);
    afterNextRender(() => {
      const observer = new ResizeObserver(([entry]) => {
        if (entry && entry.contentRect.width > 0) this.width.set(Math.round(entry.contentRect.width));
      });
      observer.observe(host);
      destroyRef.onDestroy(() => observer.disconnect());
    });
  }

  protected show(index: number): void {
    if (!this.compact()) this.active.set(index);
  }

  protected hide(): void {
    this.active.set(null);
  }

  protected onFocus(): void {
    if (this.active() === null) this.show(this.data().length - 1);
  }

  protected onKey(event: KeyboardEvent): void {
    const last = this.data().length - 1;
    const current = this.active() ?? last;
    const next: Record<string, number> = { ArrowLeft: current - 1, ArrowRight: current + 1, Home: 0, End: last };
    if (event.key === 'Escape') return this.hide();
    const target = next[event.key];
    if (target === undefined) return;
    event.preventDefault();
    this.show(Math.min(Math.max(target, 0), last));
  }

  private y(value: number): number {
    const { top, bottom } = this.box();
    return bottom - (Math.max(0, value) / this.scale().max) * (bottom - top);
  }
}
