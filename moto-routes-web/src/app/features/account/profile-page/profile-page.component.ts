import { ChangeDetectionStrategy, Component, effect, inject, signal, untracked } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule } from '@angular/forms';

import { EXPERIENCE_LEVEL_LABELS, ExperienceLevel, LICENSE_CATEGORIES, LicenseCategory, MyProfile, ProfilePatch } from '../../../core/profile/profile.models';
import { ProfileStore, fieldErrors } from '../../../core/profile/profile.store';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';

/** Los países, con su nombre en español (ISO 3166-1 alfa-2: los que Intl conoce) */
const COUNTRIES = (() => {
  const names = new Intl.DisplayNames(['es'], { type: 'region' });
  const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
  const list: { code: string; name: string }[] = [];
  for (const first of letters)
    for (const second of letters) {
      const code = first + second;
      const name = names.of(code);
      if (name && name !== code) list.push({ code, name });
    }
  return list.sort((a, b) => a.name.localeCompare(b.name, 'es'));
})();

const text = () => new FormControl('', { nonNullable: true });
const day = (iso: string | undefined) => iso?.slice(0, 10) ?? '';
/** Vacío → null (la API lo borra) */
const orNull = (value: string) => value.trim() || null;

/**
 * Mi cuenta → Datos: el nombre visible, el nombre legal (el de las entradas), nacimiento,
 * nacionalidad, teléfono, ciudad, nivel, carné, contacto de emergencia y la bio. Guarda solo lo que
 * cambia (ProfileStore.save) y marca los campos que la API rechaza.
 */
@Component({
  selector: 'app-profile-page',
  imports: [ReactiveFormsModule, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './profile-page.component.html',
  styleUrls: ['../account-section.css', './profile-page.component.css'],
})
export class ProfilePageComponent {
  protected readonly store = inject(ProfileStore);
  protected readonly countries = COUNTRIES;
  protected readonly levels = Object.entries(EXPERIENCE_LEVEL_LABELS) as [ExperienceLevel, string][];
  protected readonly categories = LICENSE_CATEGORIES;
  protected readonly errors = signal<Record<string, string>>({});
  protected readonly saved = signal(false);

  protected readonly form = new FormGroup({
    name: text(),
    firstName: text(),
    lastName: text(),
    birthDate: text(),
    nationality: text(),
    phone: text(),
    city: text(),
    experienceLevel: new FormControl<ExperienceLevel | ''>('', { nonNullable: true }),
    licenseCategory: new FormControl<LicenseCategory | ''>('', { nonNullable: true }),
    licenseIssuedAt: text(),
    contactName: text(),
    contactPhone: text(),
    bio: text(),
  });

  constructor() {
    void this.store.load();
    // Llega (o cambia) mi perfil: al formulario
    effect(() => {
      const me = this.store.me();
      if (me) untracked(() => this.fill(me));
    });
    this.form.valueChanges.subscribe(() => this.saved.set(false));
  }

  /** El error de un campo: la API lo nombra "profile.phone" o "name" */
  protected error(field: string): string | null {
    const errors = this.errors();
    return errors[`profile.${field}`] ?? errors[field] ?? null;
  }

  protected async save(): Promise<void> {
    this.errors.set({});
    this.saved.set(false);
    const failed = await this.store.save(this.patch());
    if (failed) {
      this.errors.set(fieldErrors(failed));
      return;
    }
    this.saved.set(true);
    this.form.markAsPristine();
  }

  private fill(me: MyProfile): void {
    const profile = me.profile;
    this.form.reset({
      name: me.name,
      firstName: profile?.firstName ?? '',
      lastName: profile?.lastName ?? '',
      birthDate: day(profile?.birthDate),
      nationality: profile?.nationality ?? '',
      phone: profile?.phone ?? '',
      city: profile?.city ?? '',
      experienceLevel: profile?.experienceLevel ?? '',
      licenseCategory: profile?.license?.category ?? '',
      licenseIssuedAt: day(profile?.license?.issuedAt),
      contactName: profile?.emergencyContact?.name ?? '',
      contactPhone: profile?.emergencyContact?.phone ?? '',
      bio: profile?.bio ?? '',
    }, { emitEvent: false });
  }

  // Lo que se manda: todo el formulario (lo vacío, null); el carné y el contacto van enteros o null
  private patch(): ProfilePatch {
    const value = this.form.getRawValue();
    const license = value.licenseCategory && value.licenseIssuedAt ? { category: value.licenseCategory, issuedAt: value.licenseIssuedAt } : null;
    const contact = value.contactName.trim() && value.contactPhone.trim() ? { name: value.contactName.trim(), phone: value.contactPhone.trim() } : null;
    return {
      name: value.name.trim(),
      profile: {
        firstName: orNull(value.firstName),
        lastName: orNull(value.lastName),
        birthDate: orNull(value.birthDate),
        nationality: orNull(value.nationality),
        phone: orNull(value.phone.replace(/\s+/g, '')),
        city: orNull(value.city),
        experienceLevel: value.experienceLevel || null,
        license,
        emergencyContact: contact,
        bio: orNull(value.bio),
      },
    };
  }
}
