import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RevealDirective } from '../../../../shared/ui/reveal/reveal.directive';

import { IconComponent } from '../../../../shared/ui/icon/icon.component';

/** Cómo funciona: tres pasos unidos por la línea de una carretera. */
@Component({
  selector: 'app-how-it-works',
  imports: [IconComponent, RevealDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './how-it-works.component.html',
  styleUrl: './how-it-works.component.css',
})
export class HowItWorksComponent {
  protected readonly steps = [
    { icon: 'calendar-blank', title: 'Elige ruta y fecha', text: 'Filtra por tipo de carretera, destino o guía y mira qué salidas tienen plazas.' },
    { icon: 'ticket', title: 'Reserva y paga', text: 'Pon quién va en cada plaza y paga con tarjeta. Las entradas llegan a tu cuenta.' },
    { icon: 'qr-code', title: 'Enseña tu QR y rueda', text: 'En el punto de encuentro, el guía escanea tu entrada y salís juntos.' },
  ] as const;
}
