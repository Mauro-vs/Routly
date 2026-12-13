import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { creditLabel, photoById } from '../../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../../core/photos/photo-credits';
import { BrandMarkComponent } from '../../../shared/ui/brand-mark/brand-mark.component';
import { PhotoComponent } from '../../../shared/ui/photo/photo.component';

/**
 * El marco de Entrar y Crear cuenta: la pantalla partida, con una foto y una frase a la izquierda y
 * el formulario (<ng-content>) a la derecha. En el móvil, la foto es una banda arriba.
 */
@Component({
  selector: 'app-auth-layout',
  imports: [BrandMarkComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-layout.component.html',
  styleUrl: './auth-layout.component.css',
})
export class AuthLayoutComponent {
  /** El id de la foto (photos.js) */
  readonly photoId = input.required<string>();
  readonly phrase = input.required<string>();

  protected readonly photo = computed(() => photoById(this.photoId(), PHOTO_CREDITS));
  protected readonly credit = computed(() => creditLabel(this.photo()));
}
