import { Departure } from '../../core/models/departure.model';
import { Experience } from '../../core/models/experience.model';
import { Review } from '../../core/models/review.model';
import { SalesFigures, occupancy, occupancyKpi, ratingKpi, salesKpis } from './dashboard-kpis';
import { lastMonths, sameDaysLastMonth } from './dashboard-months';

const NOW = new Date(2026, 11, 14, 10);
const MONTHS = lastMonths(NOW);
/** Intl separa la cifra del símbolo con un espacio duro. */
const plain = (text: string | null): string => (text ?? '').replace(/\s/g, ' ');

describe('dashboard-months', () => {
  it('seis meses; el último acaba hoy y los demás, en su último día', () => {
    expect(MONTHS.map((month) => month.key)).toEqual(['2026-07', '2026-08', '2026-09', '2026-10', '2026-11', '2026-12']);
    expect(MONTHS[4]!.range).toEqual({ from: '2026-11-01', to: '2026-11-30' });
    expect(MONTHS[5]!.range).toEqual({ from: '2026-12-01', to: '2026-12-14' });
    expect(MONTHS[5]!.fullLabel).toBe('diciembre de 2026');
  });

  it('los mismos días del mes pasado, también al cambiar de año y si fue más corto', () => {
    expect(sameDaysLastMonth(NOW)).toEqual({ from: '2026-11-01', to: '2026-11-14' });
    expect(sameDaysLastMonth(new Date(2027, 0, 5))).toEqual({ from: '2026-12-01', to: '2026-12-05' });
    expect(sameDaysLastMonth(new Date(2027, 2, 31))).toEqual({ from: '2027-02-01', to: '2027-02-28' });
  });
});

describe('salesKpis', () => {
  const figures = (before: number): SalesFigures => ({
    months: MONTHS.map((month, index) => ({ month, netCents: index === 5 ? 150000 : 200000, tickets: index === 5 ? 9 : 20 })),
    sameDays: { netCents: before, tickets: 10 },
  });

  it('el mes a medias se compara con los mismos días del pasado, no con el mes entero', () => {
    const [sales, tickets] = salesKpis(figures(100000));
    expect(plain(sales.value)).toBe('1500 €');
    expect(sales.note).toBe('+50 % frente a los mismos días de noviembre.');
    expect(sales.tone).toBe('up');
    expect(tickets.note).toContain('-10 %');
    expect(tickets.tone).toBe('down');
    expect(sales.trend.length).toBe(6);
  });

  it('desde cero no se inventa un porcentaje', () => {
    const [sales] = salesKpis(figures(0));
    expect(sales.note).toBe('Sin ventas en los mismos días de noviembre.');
    expect(sales.tone).toBe('flat');
  });

  it('si pagos no responde lo dice, sin cifra', () => {
    for (const kpi of salesKpis(null)) {
      expect(kpi.value).toBeNull();
      expect(kpi.note).toContain('pagos no responde');
      expect(kpi.trend).toEqual([]);
    }
  });
});

describe('occupancyKpi', () => {
  const departure = (startAt: string, seatsBooked: number, capacity: number, state = 'scheduled'): Departure =>
    ({ startAt, seatsBooked, capacity, state }) as Departure;

  it('pesa cada salida por sus plazas, y sin plazas no hay cifra', () => {
    expect(occupancy([departure('', 1, 2), departure('', 1, 8)])).toBe(0.2);
    expect(occupancy([])).toBeNull();
  });

  it('da como referencia las del mes pasado, sin contar las canceladas', () => {
    const next = departure('2026-12-20T08:00:00.000Z', 3, 12);
    const kpi = occupancyKpi([next], [next, departure('2026-11-10T08:00:00.000Z', 6, 10), departure('2026-11-12T08:00:00.000Z', 0, 10, 'cancelled')], MONTHS);
    expect(kpi.value).toBe('25');
    expect(kpi.note).toBe('Las de noviembre salieron al 60 %.');
    expect(kpi.trend.map((point) => point.value)).toEqual([60, 25]);
  });

  it('sin próximas salidas lo dice', () => {
    const kpi = occupancyKpi([], [], MONTHS);
    expect(kpi.value).toBeNull();
    expect(kpi.note).toBe('No hay salidas programadas.');
  });
});

describe('ratingKpi', () => {
  const experience = (average: number, count: number): Experience => ({ rating: { average, count, distribution: {} } }) as Experience;
  const review = (createdAt: string, rating: number, isActive = true): Review => ({ createdAt, rating, isActive, targetType: 'experience' }) as Review;

  it('la media pesa cada experiencia por sus opiniones, y las ocultas no cuentan en el mes', () => {
    const reviews = [review('2026-12-10T10:00:00.000Z', 5), review('2026-12-09T10:00:00.000Z', 1, false), review('2026-11-10T10:00:00.000Z', 4)];
    const kpi = ratingKpi([experience(5, 1), experience(4, 3), experience(0, 0)], reviews, 3, MONTHS);
    expect(kpi.value).toBe('4,3');
    expect(kpi.note).toBe('Este mes, +1 frente a noviembre.');
    expect(kpi.tone).toBe('up');
  });

  it('si no han llegado todas, el mes de la más antigua está incompleto y no se enseña', () => {
    const reviews = [review('2026-12-10T10:00:00.000Z', 5), review('2026-11-30T10:00:00.000Z', 4)];
    const kpi = ratingKpi([experience(4.5, 2)], reviews, 300, MONTHS);
    expect(kpi.trend.map((point) => point.label)).toEqual(['dic']);
    expect(kpi.note).toBe('5,0 este mes.');

    const onlyThisMonth = ratingKpi([experience(4.5, 120)], reviews.slice(0, 1), 300, MONTHS);
    expect(onlyThisMonth.note).toBe('120 opiniones.');
    expect(onlyThisMonth.trend).toEqual([]);
  });

  it('sin opiniones, o si no se han podido cargar', () => {
    expect(ratingKpi([experience(0, 0)], [], 0, MONTHS).note).toBe('Todavía no hay opiniones.');
    expect(ratingKpi(null, [], 0, MONTHS).value).toBeNull();
  });
});
