import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { ShopExperience } from '../../../../core/api/shop.models';
import { RevealDirective } from '../../../../shared/ui/reveal/reveal.directive';
import { ExperienceCardComponent } from '../../../shop/components/experience-card/experience-card.component';

/** Experiencias parecidas, al final del detalle, con la tarjeta del Shop. Sin ninguna, no se pinta. */
@Component({
  selector: 'app-related-experiences',
  imports: [ExperienceCardComponent, RevealDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './related-experiences.component.html',
  styleUrl: './related-experiences.component.css',
})
export class RelatedExperiencesComponent {
  readonly experiences = input.required<ShopExperience[]>();
}
