import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

/**
 * Las plazas reservadas de una salida, con el medidor de la marca: un tramo por plaza (con más de 20,
 * veinte partes iguales). La cifra va escrita al lado, así que el medidor es decorativo.
 */
@Component({
  selector: 'app-seat-meter',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: `
    <span class="meter" aria-hidden="true"><i [style.width.%]="share()"></i></span>
    <span class="text"><b>{{ booked() }}</b> de {{ capacity() }} {{ capacity() === 1 ? 'plaza' : 'plazas' }}</span>
  `,
  styleUrl: './seat-meter.component.css',
  host: { '[style.--steps]': 'steps()' },
})
export class SeatMeterComponent {
  readonly booked = input.required<number>();
  readonly capacity = input.required<number>();

  protected readonly share = computed(() => (this.capacity() > 0 ? Math.min(100, (this.booked() / this.capacity()) * 100) : 0));
  protected readonly steps = computed(() => Math.min(Math.max(this.capacity(), 1), 20));
}
