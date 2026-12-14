import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { AuthStore } from '../../core/auth/auth.store';
import { BrandMarkComponent } from '../../shared/ui/brand-mark/brand-mark.component';

/** El pie: la marca y qué es Routly, y los enlaces en tres grupos (explorar, la cuenta y el proyecto). */
@Component({
  selector: 'app-site-footer',
  imports: [RouterLink, BrandMarkComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './site-footer.component.html',
  styleUrl: './site-footer.component.css',
  host: { role: 'contentinfo' },
})
export class SiteFooterComponent {
  protected readonly auth = inject(AuthStore);
}
