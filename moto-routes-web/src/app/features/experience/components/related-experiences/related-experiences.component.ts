import { ChangeDetectionStrategy, Component, input } from '@angular/core';

import { ShopExperience } from '../../../../core/api/shop.models';
import { ExperienceCardComponent } from '../../../shop/components/experience-card/experience-card.component';

/** Experiencias parecidas, al final del detalle, con la tarjeta del Shop. Sin ninguna, no se pinta. */
@Component({
  selector: 'app-related-experiences',
  imports: [ExperienceCardComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './related-experiences.component.html',
  styleUrl: './related-experiences.component.css',
})
export class RelatedExperiencesComponent {
  readonly experiences = input.required<ShopExperience[]>();
}
