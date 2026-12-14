import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopExperience } from '../../../../core/api/shop.models';
import { sceneFor } from '../../../../shared/ui/photo/landscape';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { PhotoFlightDirective } from '../../../../shared/ui/photo-flight/photo-flight.directive';
import { RevealDirective } from '../../../../shared/ui/reveal/reveal.directive';
import { SkeletonComponent } from '../../../../shared/ui/skeleton/skeleton.component';
import { StarsComponent } from '../../../../shared/ui/stars/stars.component';
import { formatHours, formatPrice, formatRating, formatShortDate } from '../../../../shared/utils/shop-format';

/**
 * Las experiencias destacadas en mosaico: una grande y las demás alrededor. Con cinco, tres o una
 * (las que da el store); cada tarjeta entera es el enlace a su detalle.
 */
@Component({
  selector: 'app-featured-experiences',
  imports: [RouterLink, PhotoComponent, PhotoFlightDirective, RevealDirective, SkeletonComponent, StarsComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './featured-experiences.component.html',
  styleUrl: './featured-experiences.component.css',
})
export class FeaturedExperiencesComponent {
  readonly experiences = input.required<ShopExperience[]>();
  readonly loading = input(false);

  protected readonly placeholders = [1, 2, 3, 4, 5];
  protected readonly scene = sceneFor;
  protected readonly hours = formatHours;
  protected readonly price = formatPrice;
  protected readonly rating = formatRating;
  protected readonly date = formatShortDate;
}
