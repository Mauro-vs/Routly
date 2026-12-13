/** Con estas plazas o menos, la etiqueta avisa */
const FEW_SEATS = 3;

export interface SeatsLabel {
  text: string;
  tone: 'lime' | 'warn' | 'danger';
}

/** Las plazas que quedan, para una .badge: "8 plazas", "Quedan 2", "Completa". Sin el dato, nada. */
export function seatsLabel(left: number | null | undefined): SeatsLabel | null {
  if (left === null || left === undefined) return null;
  if (left <= 0) return { text: 'Completa', tone: 'danger' };
  if (left <= FEW_SEATS) return { text: left === 1 ? 'Queda 1' : `Quedan ${left}`, tone: 'warn' };
  return { text: `${left} plazas`, tone: 'lime' };
}
