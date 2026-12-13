import { ChangeDetectionStrategy, Component } from '@angular/core';

/** Una carretera cortada por una valla: el dibujo de "por aquí no hay nada". Es decorativo. */
@Component({
  selector: 'ui-road-closed',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './road-closed.component.html',
  styleUrl: './road-closed.component.css',
  host: { 'aria-hidden': 'true' },
})
export class RoadClosedComponent {}
