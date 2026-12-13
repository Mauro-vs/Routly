import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

const part = (options: Intl.DateTimeFormatOptions) => {
  // En la hora de la península, la de las salidas
  const format = new Intl.DateTimeFormat('es-ES', { ...options, timeZone: 'Europe/Madrid' });
  return (iso: string) => format.format(new Date(iso)).replace('.', '');
};
const weekday = part({ weekday: 'short' });
const day = part({ day: 'numeric' });
const month = part({ month: 'short' });

/**
 * Una fecha como la hoja de un calendario: el día de la semana, el número en grande y el mes, en una
 * placa blanca con el capuchón lima del hito. Es decorativa: quien la usa escribe la fecha al lado.
 */
@Component({
  selector: 'ui-date-plate',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './date-plate.component.html',
  styleUrl: './date-plate.component.css',
  host: { 'aria-hidden': 'true' },
})
export class DatePlateComponent {
  readonly date = input.required<string>();

  protected readonly weekday = computed(() => weekday(this.date()));
  protected readonly day = computed(() => day(this.date()));
  protected readonly month = computed(() => month(this.date()));
}
