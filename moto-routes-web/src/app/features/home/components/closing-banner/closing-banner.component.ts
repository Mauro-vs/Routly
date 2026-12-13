import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { creditLabel, photoById } from '../../../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../../../core/photos/photo-credits';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';

/** La banda que cierra el Home: una foto a sangre y la última invitación a ver las experiencias. */
@Component({
  selector: 'app-closing-banner',
  imports: [RouterLink, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './closing-banner.component.html',
  styleUrl: './closing-banner.component.css',
})
export class ClosingBannerComponent {
  protected readonly photo = photoById('moto-pareja', PHOTO_CREDITS);
  protected readonly credit = creditLabel(this.photo);
}
