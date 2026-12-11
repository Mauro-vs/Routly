import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { Order } from '../../../core/checkout/checkout.models';
import { MyOrdersStore } from '../../../core/checkout/my-orders.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatCents, formatShortDate, plural } from '../../../shared/utils/shop-format';
import { ORDER_STATE } from '../order-labels';

/** /mi-cuenta/compras: mis pedidos (código, fecha, total y estado), cada uno a su detalle */
@Component({
  selector: 'app-orders-page',
  imports: [RouterLink, IconComponent, SkeletonComponent],
  providers: [MyOrdersStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './orders-page.component.html',
  styleUrl: './orders-page.component.css',
})
export class OrdersPageComponent {
  protected readonly store = inject(MyOrdersStore);
  protected readonly states = ORDER_STATE;
  protected readonly price = formatCents;
  protected readonly date = formatShortDate;
  protected readonly seats = (count: number) => plural(count, 'plaza', 'plazas');
  protected readonly titles = (order: Order) => order.items.map((item) => item.experienceTitle).join(' · ');

  constructor() {
    void this.store.load();
  }
}
