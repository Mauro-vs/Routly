const DAY = 24 * 60 * 60 * 1000;

// El día en la península (la hora de las salidas): "2026-12-14"
const madridDay = new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Madrid' });
const dayNumber = (date: Date) => Date.parse(madridDay.format(date)) / DAY;

/** Cuánto falta para una salida, por días de calendario: "Faltan 13 días", "Es mañana", "Es hoy". */
export function countdown(iso: string, now: Date = new Date()): string {
  const days = dayNumber(new Date(iso)) - dayNumber(now);
  if (days <= 0) return 'Es hoy';
  return days === 1 ? 'Es mañana' : `Faltan ${days} días`;
}
