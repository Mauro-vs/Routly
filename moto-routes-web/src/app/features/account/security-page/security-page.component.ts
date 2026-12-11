import { ChangeDetectionStrategy, Component, inject, signal } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';

import { AuthService } from '../../../core/auth/auth.service';
import { passwordErrorMessage } from '../auth-errors';

/** Como en auth: 8 caracteres o más, con una letra y un número */
const STRONG = /^(?=.*\p{L})(?=.*\d).{8,128}$/u;

/**
 * Mi cuenta → Seguridad: cambiar la contraseña (auth cierra las demás sesiones y renueva esta) y
 * cerrar la sesión, aquí o en todos los dispositivos.
 */
@Component({
  selector: 'app-security-page',
  imports: [ReactiveFormsModule],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './security-page.component.html',
  styleUrl: '../account-section.css',
})
export class SecurityPageComponent {
  private readonly auth = inject(AuthService);

  protected readonly saving = signal(false);
  protected readonly submitted = signal(false);
  protected readonly error = signal<string | null>(null);
  protected readonly saved = signal(false);
  protected readonly leaving = signal(false);

  protected readonly form = new FormGroup({
    currentPassword: new FormControl('', { nonNullable: true, validators: Validators.required }),
    newPassword: new FormControl('', { nonNullable: true, validators: [Validators.required, Validators.pattern(STRONG)] }),
  });

  protected invalid(name: 'currentPassword' | 'newPassword'): boolean {
    const control = this.form.controls[name];
    return control.invalid && (this.submitted() || control.touched);
  }

  protected async change(): Promise<void> {
    this.submitted.set(true);
    this.error.set(null);
    this.saved.set(false);
    if (this.form.invalid) return;
    const { currentPassword, newPassword } = this.form.getRawValue();
    if (currentPassword === newPassword) {
      this.error.set('La nueva contraseña tiene que ser distinta de la actual.');
      return;
    }
    this.saving.set(true);
    try {
      await this.auth.changePassword(currentPassword, newPassword);
      this.form.reset();
      this.submitted.set(false);
      this.saved.set(true);
    } catch (error) {
      this.error.set(passwordErrorMessage(error));
    } finally {
      this.saving.set(false);
    }
  }

  protected async logout(everywhere: boolean): Promise<void> {
    this.leaving.set(true);
    // AuthService lleva al inicio al salir de una página privada
    await (everywhere ? this.auth.logoutAll() : this.auth.logout());
  }
}
