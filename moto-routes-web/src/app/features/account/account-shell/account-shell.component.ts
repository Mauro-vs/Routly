import { ChangeDetectionStrategy, Component, computed, inject } from '@angular/core';
import { RouterLink, RouterLinkActive, RouterOutlet } from '@angular/router';

import { AuthStore } from '../../../core/auth/auth.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { MonogramComponent } from '../../../shared/ui/monogram/monogram.component';
import { IconName } from '../../../shared/ui/icon/icons.generated';

interface AccountLink {
  path: string;
  label: string;
  icon: IconName;
  /** Solo para quien compra (el admin no) */
  buyer?: boolean;
}

const LINKS: readonly AccountLink[] = [
  { path: '/mi-cuenta', label: 'Resumen', icon: 'squares-four' },
  { path: '/mi-cuenta/datos', label: 'Datos', icon: 'user' },
  { path: '/mi-cuenta/documento', label: 'Documento', icon: 'identification-card', buyer: true },
  { path: '/mi-cuenta/entradas', label: 'Entradas', icon: 'ticket', buyer: true },
  { path: '/mi-cuenta/compras', label: 'Compras', icon: 'receipt', buyer: true },
  { path: '/mi-cuenta/seguridad', label: 'Seguridad', icon: 'lock-key' },
  { path: '/mi-cuenta/privacidad', label: 'Privacidad', icon: 'shield-check' },
];

/**
 * El marco de Mi cuenta: la banda con el saludo, el menú lateral (pestañas que se desplazan en el
 * móvil) y la sección elegida (<router-outlet>). Solo con sesión (authGuard en la ruta).
 */
@Component({
  selector: 'app-account-shell',
  imports: [RouterLink, RouterLinkActive, RouterOutlet, IconComponent, MonogramComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './account-shell.component.html',
  styleUrl: './account-shell.component.css',
})
export class AccountShellComponent {
  protected readonly store = inject(AuthStore);
  protected readonly links = computed(() => LINKS.filter((link) => !link.buyer || !this.store.isAdmin()));

  /** En el móvil las pestañas no caben: la de la sección abierta, a la vista */
  protected reveal(tabs: HTMLElement, tab: HTMLElement): void {
    tabs.scrollLeft = tab.offsetLeft - tabs.offsetLeft - 24;
  }
}
