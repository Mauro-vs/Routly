import { ChangeDetectionStrategy, Component, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { ShopExperienceDetail } from '../../../../core/api/shop.models';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { MonogramComponent } from '../../../../shared/ui/monogram/monogram.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';

/** El anfitrión en el detalle: la foto de su zona, su monograma, quién es, en qué idioma guía y sus enlaces. */
@Component({
  selector: 'app-host-panel',
  imports: [RouterLink, IconComponent, MonogramComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './host-panel.component.html',
  styleUrl: './host-panel.component.css',
})
export class HostPanelComponent {
  readonly host = input.required<NonNullable<ShopExperienceDetail['host']>>();
  /** El idioma de esta salida, ya escrito: "Español" */
  readonly language = input.required<string>();
}
