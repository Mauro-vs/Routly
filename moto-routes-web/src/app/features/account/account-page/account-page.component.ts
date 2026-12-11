import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthStore } from '../../../core/auth/auth.store';
import { COMPLETENESS_LABELS } from '../../../core/profile/profile.models';
import { ProfileStore } from '../../../core/profile/profile.store';
import { MyTicketsStore } from '../../../core/tickets/my-tickets.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatTime, formatWeekdayDate } from '../../../shared/utils/shop-format';

/**
 * Mi cuenta, el resumen: cuánto está completo mi perfil (y qué falta) y mi próxima salida. Va dentro
 * del marco de Mi cuenta (AccountShellComponent). El admin no compra: sin próxima salida.
 */
@Component({
  selector: 'app-account-page',
  imports: [RouterLink, IconComponent, SkeletonComponent],
  providers: [MyTicketsStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-page.component.html',
  styleUrls: ['../account-section.css', './account-page.component.css'],
})
export class AccountPageComponent {
  protected readonly auth = inject(AuthStore);
  protected readonly profile = inject(ProfileStore);
  protected readonly tickets = inject(MyTicketsStore);

  protected readonly day = formatWeekdayDate;
  protected readonly time = formatTime;
  protected readonly missing = computed(() => (this.profile.completeness()?.missing ?? []).map((field) => COMPLETENESS_LABELS[field] ?? field));
  /** La entrada más cercana (la lista llega ordenada) */
  protected readonly next = computed(() => this.tickets.tickets().find((ticket) => ticket.state === 'valid') ?? null);

  constructor() {
    void this.profile.load();
    if (!this.auth.isAdmin()) void this.tickets.load('upcoming');
  }
}
