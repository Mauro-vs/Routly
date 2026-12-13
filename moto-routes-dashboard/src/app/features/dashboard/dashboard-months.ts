// Los meses del Dashboard: los seis últimos, con el de ahora a medias.
import { DayRange } from './services/dashboard-insights.service';

/** Meses de las gráficas: el actual y los cinco anteriores. */
export const MONTHS_BACK = 6;

const shortName = new Intl.DateTimeFormat('es-ES', { month: 'short' });
const longName = new Intl.DateTimeFormat('es-ES', { month: 'long' });
const fullName = new Intl.DateTimeFormat('es-ES', { month: 'long', year: 'numeric' });

export interface Month {
  /** "2026-12" */
  key: string;
  /** "dic" */
  label: string;
  /** "diciembre" */
  name: string;
  /** "diciembre de 2026" */
  fullLabel: string;
  range: DayRange;
}

const pad = (value: number): string => String(value).padStart(2, '0');
const day = (date: Date): string => `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
const lastDayOf = (year: number, month: number): number => new Date(year, month + 1, 0).getDate();

/** El mes ("2026-12") de una fecha, en la hora local. */
export function monthKey(date: Date): string {
  return day(date).slice(0, 7);
}

/** Los seis últimos meses, del más antiguo al de ahora, que acaba hoy. */
export function lastMonths(now: Date): Month[] {
  return Array.from({ length: MONTHS_BACK }, (_, index) => {
    const first = new Date(now.getFullYear(), now.getMonth() - (MONTHS_BACK - 1 - index), 1);
    const current = index === MONTHS_BACK - 1;
    const last = current ? now : new Date(first.getFullYear(), first.getMonth(), lastDayOf(first.getFullYear(), first.getMonth()));
    return {
      key: monthKey(first),
      label: shortName.format(first).replace('.', ''),
      name: longName.format(first),
      fullLabel: fullName.format(first),
      range: { from: day(first), to: day(last) },
    };
  });
}

/**
 * Los mismos días del mes pasado: un mes a medias no se compara con uno entero. Si el pasado es más
 * corto (hoy es 31 y tuvo 30), hasta su último día.
 */
export function sameDaysLastMonth(now: Date): DayRange {
  const first = new Date(now.getFullYear(), now.getMonth() - 1, 1);
  const last = Math.min(now.getDate(), lastDayOf(first.getFullYear(), first.getMonth()));
  return { from: day(first), to: day(new Date(first.getFullYear(), first.getMonth(), last)) };
}
