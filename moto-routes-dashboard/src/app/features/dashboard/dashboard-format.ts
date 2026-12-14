// Textos de las salidas que comparten la cabecera y la agenda del Dashboard.

const DAY = 24 * 60 * 60 * 1000;

// El día en la península (la hora de las salidas): "2026-12-14"
const madridDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const dayNumber = (time: number): number => Date.parse(madridDay.format(time)) / DAY;

const shortDateFormat = new Intl.DateTimeFormat('es-ES', {
  day: 'numeric',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
});

/**
 * Días de calendario que faltan desde `from` (la última carga, como las cifras de la página), los
 * mismos que cuenta la web. La que sale hoy y aún no ha salido cuenta como 1.
 */
export function daysUntil(iso: string, from: Date): number {
  const start = Date.parse(iso);
  if (start <= from.getTime()) return 0;
  return Math.max(1, dayNumber(start) - dayNumber(from.getTime()));
}

/** "11 nov, 07:00". */
export function shortDate(iso: string): string {
  return shortDateFormat.format(new Date(iso)).replace('.', '');
}

/** "1 plaza", "8 plazas". */
export function seats(capacity: number): string {
  return `${capacity} ${capacity === 1 ? 'plaza' : 'plazas'}`;
}
