import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ListPage } from '../../../../core/models/list-query.model';
import { Review } from '../../../../core/models/review.model';
import { ORDER_STATES, Sale, centsToEuros } from '../../../../core/models/sale.model';
import { MonogramComponent } from '../../../../shared/components/monogram/monogram.component';
import { RatingStarsComponent } from '../../../../shared/components/rating-summary/rating-stars/rating-stars.component';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { formatMoney, formatRelativeTime } from '../../../../shared/utils/format';
import { Block } from '../../services/dashboard-insights.store';

const REVIEWS = 4;

/** Lo último que ha pasado: los pedidos y las opiniones más recientes. */
@Component({
  selector: 'app-dashboard-activity',
  imports: [RouterLink, MonogramComponent, RatingStarsComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './dashboard-activity.component.html',
  styleUrls: ['../dashboard-sheet.css', './dashboard-activity.component.css'],
})
export class DashboardActivityComponent {
  readonly orders = input.required<Block<readonly Sale[]>>();
  readonly reviews = input.required<Block<ListPage<Review>>>();
  /** Momento de la última carga: "hace 2 h" se cuenta desde aquí. */
  readonly loadedAt = input.required<Date>();

  protected readonly states = ORDER_STATES;
  protected readonly latest = computed(() => this.reviews().data?.items.slice(0, REVIEWS) ?? []);

  protected money(cents: number): string {
    return formatMoney(centsToEuros(cents));
  }

  protected ago(iso: string): string {
    return formatRelativeTime(iso, this.loadedAt());
  }

  protected what(sale: Sale): string {
    const [first, ...rest] = sale.items;
    if (!first) return sale.code;
    return rest.length > 0 ? `${first.experienceTitle} y ${rest.length} más` : first.experienceTitle;
  }
}
