import { ChangeDetectionStrategy, Component } from '@angular/core';

import { LOGIN_PHOTO } from '../../../../core/photos/login-photo';
import { BrandMarkComponent } from '../../../../shared/components/brand-mark/brand-mark.component';
import { ThemeToggleComponent } from '../../../../shared/components/theme-toggle/theme-toggle.component';
import { srcsetFor } from '../../../../shared/utils/photo-src';

/**
 * Marco del inicio de sesión y del registro: a un lado, la foto con el logo grande y la frase; al
 * otro, el formulario en su tarjeta (<ng-content>). En el móvil, la foto es una banda arriba.
 */
@Component({
  selector: 'app-auth-shell',
  imports: [BrandMarkComponent, ThemeToggleComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './auth-shell.component.html',
  styleUrl: './auth-shell.component.css',
})
export class AuthShellComponent {
  protected readonly photo = LOGIN_PHOTO;
  protected readonly srcset = srcsetFor(LOGIN_PHOTO.url, [640, 1024, 1600, 2400]);
}
