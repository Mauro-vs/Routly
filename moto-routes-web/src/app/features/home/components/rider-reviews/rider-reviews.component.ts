import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';
import { RevealDirective } from '../../../../shared/ui/reveal/reveal.directive';

import { MonogramComponent } from '../../../../shared/ui/monogram/monogram.component';
import { StarsComponent } from '../../../../shared/ui/stars/stars.component';
import { formatLongDate, formatRelativeDate } from '../../../../shared/utils/relative-date';
import { HomeReview } from '../../home.store';

/** Lo que dicen los riders: la mejor opinión de tres experiencias. Sin opiniones, no se pinta. */
@Component({
  selector: 'app-rider-reviews',
  imports: [RouterLink, MonogramComponent, StarsComponent, RevealDirective],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './rider-reviews.component.html',
  styleUrl: './rider-reviews.component.css',
})
export class RiderReviewsComponent {
  readonly reviews = input.required<HomeReview[]>();

  protected readonly when = (iso: string) => formatRelativeDate(iso);
  protected readonly longDate = formatLongDate;
}
