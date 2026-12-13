// Las cuatro cifras de arriba del Dashboard. Son funciones sin estado: reciben los datos ya pedidos.
import { Departure } from '../../core/models/departure.model';
import { Experience } from '../../core/models/experience.model';
import { Review } from '../../core/models/review.model';
import { centsToEuros } from '../../core/models/sale.model';
import { Kpi } from '../../shared/components/kpi-card/kpi-card.component';
import { formatEuros, formatNumber } from '../../shared/utils/format';
import { Month, monthKey } from './dashboard-months';

/** Las ventas de un mes. */
export interface MonthSales {
  month: Month;
  netCents: number;
  tickets: number;
}

export interface SalesFigures {
  /** Los seis últimos meses, del más antiguo al de ahora. */
  months: readonly MonthSales[];
  /** Los mismos días del mes pasado, para comparar un mes a medias. */
  sameDays: { netCents: number; tickets: number };
}

const decimal = new Intl.NumberFormat('es-ES', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
const signed = new Intl.NumberFormat('es-ES', { signDisplay: 'exceptZero', maximumFractionDigits: 1 });
const percent = (value: number): string => `${formatNumber(value)} %`;

type Note = Pick<Kpi, 'note' | 'tone'>;
const NO_PAYMENTS: Note = { note: 'El servicio de pagos no responde.', tone: 'flat' };

const toneOf = (change: number): Kpi['tone'] => (change > 0 ? 'up' : change < 0 ? 'down' : 'flat');

/** Cuánto sube o baja frente a los mismos días del mes pasado. Desde cero no hay porcentaje. */
function change(now: number, before: number, lastMonth: string, nothing: string): Note {
  if (before === 0) return { note: `${nothing} en los mismos días de ${lastMonth}.`, tone: 'flat' };
  const ratio = Math.round(((now - before) / before) * 100);
  if (ratio === 0) return { note: `Igual que en los mismos días de ${lastMonth}.`, tone: 'flat' };
  return { note: `${signed.format(ratio)} % frente a los mismos días de ${lastMonth}.`, tone: toneOf(ratio) };
}

/** Las ventas y las entradas del mes. Con `figures` a null, pagos no ha respondido. */
export function salesKpis(figures: SalesFigures | null): [Kpi, Kpi] {
  const now = figures?.months.at(-1);
  const lastMonth = figures?.months.at(-2)?.month.name ?? '';
  const trend = (pick: (item: MonthSales) => number) =>
    (figures?.months ?? []).map((item) => ({ label: item.month.label, fullLabel: item.month.fullLabel, value: pick(item) }));

  const sales = { label: 'Ventas del mes', format: formatEuros, trend: trend((item) => centsToEuros(item.netCents)) };
  const tickets = { label: 'Entradas vendidas', trend: trend((item) => item.tickets) };
  if (!figures || !now) return [{ ...sales, value: null, ...NO_PAYMENTS }, { ...tickets, value: null, ...NO_PAYMENTS }];

  return [
    { ...sales, value: formatEuros(centsToEuros(now.netCents)), ...change(now.netCents, figures.sameDays.netCents, lastMonth, 'Sin ventas') },
    { ...tickets, value: formatNumber(now.tickets), ...change(now.tickets, figures.sameDays.tickets, lastMonth, 'Sin entradas') },
  ];
}

/** Qué parte de las plazas está reservada, de 0 a 1. null si no hay plazas. */
export function occupancy(departures: readonly Departure[]): number | null {
  const capacity = departures.reduce((sum, departure) => sum + departure.capacity, 0);
  if (capacity === 0) return null;
  return departures.reduce((sum, departure) => sum + (departure.seatsBooked ?? 0), 0) / capacity;
}

/**
 * La ocupación de las próximas salidas. Aún se están vendiendo, así que no se dice que suba o baje
 * frente a las del mes pasado, que ya salieron: se da su cifra como referencia.
 */
export function occupancyKpi(upcoming: readonly Departure[], all: readonly Departure[], months: readonly Month[]): Kpi {
  const past = months.map((month) => ({
    month,
    share: occupancy(all.filter((item) => item.state !== 'cancelled' && monthKey(new Date(item.startAt)) === month.key)),
  }));
  const last = past.at(-2);
  const share = occupancy(upcoming);
  const asPercent = (value: number): number => Math.round(value * 100);

  return {
    label: 'Ocupación de las próximas salidas',
    value: share === null ? null : formatNumber(asPercent(share)),
    unit: '%',
    note:
      share === null
        ? 'No hay salidas programadas.'
        : last && last.share !== null
          ? `Las de ${last.month.name} salieron al ${percent(asPercent(last.share))}.`
          : `En ${last?.month.name ?? 'el mes pasado'} no hubo salidas.`,
    tone: 'flat',
    format: percent,
    trend: past.flatMap(({ month, share: value }) =>
      value === null ? [] : [{ label: month.label, fullLabel: month.fullLabel, value: asPercent(value) }],
    ),
  };
}

const average = (reviews: readonly Review[]): number | null =>
  reviews.length === 0 ? null : reviews.reduce((sum, review) => sum + review.rating, 0) / reviews.length;

/**
 * La nota media de las experiencias (la que calcula la API con las opiniones visibles) y cómo va este
 * mes frente al pasado.
 *
 * @param reviews las últimas opiniones, de la más reciente a la más antigua
 * @param total   cuántas hay: si no han llegado todas, el mes de la más antigua está incompleto y
 *                no se enseña, ni los anteriores
 */
export function ratingKpi(
  experiences: readonly Experience[] | null,
  reviews: readonly Review[] | null,
  total: number,
  months: readonly Month[],
): Kpi {
  const label = 'Nota media';
  const rated = (experiences ?? []).filter((item) => (item.rating?.count ?? 0) > 0);
  const count = rated.reduce((sum, item) => sum + item.rating!.count, 0);
  const base: Kpi = { label, value: null, note: 'Todavía no hay opiniones.', tone: 'flat', trend: [], format: (value) => decimal.format(value) };
  if (!experiences || !reviews) return { ...base, note: 'No se han podido cargar las opiniones.' };
  if (count === 0) return base;

  const value = rated.reduce((sum, item) => sum + item.rating!.average * item.rating!.count, 0) / count;
  const oldest = reviews.at(-1);
  const incomplete = total > reviews.length && oldest ? monthKey(new Date(oldest.createdAt)) : '';
  const visible = reviews.filter((review) => review.isActive && review.targetType === 'experience');
  const byMonth = months
    .filter((month) => month.key > incomplete)
    .map((month) => ({ month, value: average(visible.filter((review) => monthKey(new Date(review.createdAt)) === month.key)) }));

  const now = byMonth.at(-1)?.value ?? null;
  const before = byMonth.at(-2)?.value ?? null;
  const difference = now !== null && before !== null ? Math.round((now - before) * 10) / 10 : null;
  const lastMonth = months.at(-2)?.name ?? '';

  return {
    ...base,
    value: decimal.format(value),
    unit: 'de 5',
    ...(now === null
      ? // Este mes hay más opiniones de las que se piden: no se sabe su media, pero sí cuántas hay
        { note: byMonth.length === 0 ? `${formatNumber(count)} opiniones.` : 'Sin opiniones este mes.' }
      : difference === null
        ? { note: `${decimal.format(now)} este mes.` }
        : difference === 0
          ? { note: `Este mes, igual que en ${lastMonth}.` }
          : { note: `Este mes, ${signed.format(difference)} frente a ${lastMonth}.`, tone: toneOf(difference) }),
    trend: byMonth.flatMap(({ month, value: mean }) =>
      mean === null ? [] : [{ label: month.label, fullLabel: month.fullLabel, value: mean }],
    ),
  };
}
