import { ChangeDetectionStrategy, Component } from '@angular/core';

import { PHOTO_CREDITS } from '../../core/photos/photo-credits';
import { PhotoComponent } from '../../shared/ui/photo/photo.component';

const SOURCES = { unsplash: 'Unsplash', wikimedia: 'Wikimedia Commons' };

/** Todas las fotos de la web con su autor, de dónde salen y su licencia (en las de Wikimedia es obligatorio). */
@Component({
  selector: 'app-credits-page',
  imports: [PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './credits-page.component.html',
  styleUrl: './credits-page.component.css',
})
export class CreditsPageComponent {
  protected readonly photos = PHOTO_CREDITS;
  protected readonly source = SOURCES;
}
