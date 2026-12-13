import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { ShopRoute } from '../../../../core/api/shop.models';
import { formatKm } from '../../../../shared/utils/shop-format';
import { routeStops } from './route-stops';

/**
 * El itinerario: la salida, los puntos de paso y la llegada como una carretera que baja, cada uno con
 * su kilómetro. Los kilómetros de en medio son aproximados (ver route-stops.ts) y así se dice.
 * Sin puntos de paso no se pinta: la salida y la llegada ya están en el panel de la ruta.
 */
@Component({
  selector: 'app-itinerary',
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './itinerary.component.html',
  styleUrl: './itinerary.component.css',
})
export class ItineraryComponent {
  readonly route = input.required<ShopRoute>();

  protected readonly stops = computed(() => routeStops(this.route()));
  protected readonly km = formatKm;
}
