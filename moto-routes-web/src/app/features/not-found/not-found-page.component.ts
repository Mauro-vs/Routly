import { ChangeDetectionStrategy, Component } from '@angular/core';
import { RouterLink } from '@angular/router';

import { creditLabel, photoById } from '../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../core/photos/photo-credits';
import { PhotoComponent } from '../../shared/ui/photo/photo.component';

/** Una dirección que no existe: una carretera y la señal de que está cortada, y por dónde seguir. */
@Component({
  selector: 'app-not-found-page',
  imports: [RouterLink, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './not-found-page.component.html',
  styleUrl: './not-found-page.component.css',
})
export class NotFoundPageComponent {
  protected readonly photo = photoById('carretera-guardarrail', PHOTO_CREDITS);
  protected readonly credit = creditLabel(this.photo);
}
