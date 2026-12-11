import { ChangeDetectionStrategy, Component, computed, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

import { AuthStore } from '../../../core/auth/auth.store';
import { Language } from '../../../core/profile/profile.models';
import { ProfileStore } from '../../../core/profile/profile.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';

/**
 * Mi cuenta → Privacidad: mis preferencias (avisos, publicidad e idioma), descargar mis datos (JSON)
 * y qué guardamos del documento y durante cuánto. ticketEmails no se enseña (aún no hay correos:
 * la fase 7 no se hizo) pero se conserva al guardar.
 */
@Component({
  selector: 'app-privacy-page',
  imports: [ReactiveFormsModule, IconComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './privacy-page.component.html',
  styleUrl: '../account-section.css',
})
export class PrivacyPageComponent {
  protected readonly store = inject(ProfileStore);
  protected readonly auth = inject(AuthStore);
  protected readonly saved = signal(false);
  protected readonly downloading = signal(false);
  protected readonly hasDocument = computed(() => !!this.store.profile()?.document);

  protected readonly form = new FormGroup({
    ticketEmails: new FormControl(true, { nonNullable: true }),
    reminders: new FormControl(true, { nonNullable: true }),
    marketing: new FormControl(false, { nonNullable: true }),
    language: new FormControl<Language>('es', { nonNullable: true }),
  });

  constructor() {
    void this.store.load();
    effect(() => {
      const preferences = this.store.profile()?.preferences;
      if (preferences) untracked(() => this.form.reset(preferences, { emitEvent: false }));
    });
    this.form.valueChanges.subscribe(() => this.saved.set(false));
  }

  protected async save(): Promise<void> {
    this.saved.set(false);
    const failed = await this.store.save({ profile: { preferences: this.form.getRawValue() } });
    if (!failed) this.saved.set(true);
  }

  protected async download(): Promise<void> {
    this.downloading.set(true);
    try {
      await this.store.download();
    } finally {
      this.downloading.set(false);
    }
  }
}
