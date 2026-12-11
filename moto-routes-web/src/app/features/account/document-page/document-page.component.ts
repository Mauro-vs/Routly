import { ChangeDetectionStrategy, Component, computed, inject, input, signal, viewChild } from '@angular/core';
import { FormControl, FormGroup, ReactiveFormsModule, Validators } from '@angular/forms';
import { Router } from '@angular/router';

import { safeReturnUrl } from '../../../core/auth/auth.guards';
import { DocumentType } from '../../../core/checkout/checkout.models';
import { DOCUMENT_LABELS, DOCUMENT_TYPES, documentValidator, maskDocument, normalizeDocument } from '../../../core/identity/identity';
import { ProfileStore, fieldErrors } from '../../../core/profile/profile.store';
import { ConfirmDialogComponent } from '../../../shared/ui/confirm-dialog/confirm-dialog.component';
import { SkeletonComponent } from '../../../shared/ui/skeleton/skeleton.component';
import { formatShortDate } from '../../../shared/utils/shop-format';

/**
 * Mi cuenta → Documento: el que tengo (solo el tipo y los 4 últimos, "DNI •••• 678Z") y "Cambiar",
 * que abre tipo, número y el consentimiento (obligatorio para guardarlo). Retirar el consentimiento
 * borra el documento: antes, el aviso. Con ?volver= (desde el carrito) vuelve allí al guardar.
 */
@Component({
  selector: 'app-document-page',
  imports: [ReactiveFormsModule, ConfirmDialogComponent, SkeletonComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './document-page.component.html',
  styleUrls: ['../account-section.css', './document-page.component.css'],
})
export class DocumentPageComponent {
  protected readonly store = inject(ProfileStore);
  private readonly router = inject(Router);
  private readonly withdrawDialog = viewChild.required(ConfirmDialogComponent);

  /** De la URL (withComponentInputBinding): a dónde volver al guardar */
  readonly volver = input<string>();

  protected readonly types = DOCUMENT_TYPES;
  protected readonly labels = DOCUMENT_LABELS;
  protected readonly date = formatShortDate;
  protected readonly editing = signal(false);
  protected readonly submitted = signal(false);
  protected readonly serverError = signal<string | null>(null);
  protected readonly notice = signal<string | null>(null);

  protected readonly document = computed(() => this.store.profile()?.document ?? null);
  protected readonly masked = computed(() => {
    const document = this.document();
    return document ? maskDocument(document.type, document.last4) : null;
  });
  protected readonly consentAt = computed(() => this.store.profile()?.privacy?.dataProcessingAcceptedAt ?? null);
  /** Sin documento, el formulario sale abierto */
  protected readonly showForm = computed(() => this.editing() || (this.store.status() === 'ready' && !this.document()));

  protected readonly form = new FormGroup(
    {
      documentType: new FormControl<DocumentType>('dni', { nonNullable: true }),
      documentNumber: new FormControl('', { nonNullable: true }),
      consent: new FormControl(false, { nonNullable: true, validators: Validators.requiredTrue }),
    },
    { validators: documentValidator({ required: true }) },
  );

  constructor() {
    void this.store.load();
  }

  protected get documentProblem(): string | null {
    return this.submitted() || this.form.controls.documentNumber.touched ? ((this.form.errors?.['document'] as string | undefined) ?? null) : null;
  }

  protected edit(): void {
    this.form.reset({ documentType: this.document()?.type ?? 'dni', documentNumber: '', consent: !!this.consentAt() });
    this.submitted.set(false);
    this.serverError.set(null);
    this.editing.set(true);
  }

  protected async save(): Promise<void> {
    this.submitted.set(true);
    this.serverError.set(null);
    this.notice.set(null);
    if (this.form.invalid) return;
    const value = this.form.getRawValue();
    const failed = await this.store.save({
      profile: {
        document: { type: value.documentType, number: normalizeDocument(value.documentNumber) },
        privacy: { dataProcessingAccepted: true },
      },
    });
    if (failed) {
      const errors = fieldErrors(failed);
      this.serverError.set(errors['profile.document.number'] ?? this.store.error());
      return;
    }
    this.editing.set(false);
    this.notice.set('Documento guardado.');
    const back = this.volver();
    if (back) await this.router.navigateByUrl(safeReturnUrl(back));
  }

  /** Retirar el consentimiento: la API borra el documento */
  protected async withdraw(): Promise<void> {
    if (!(await this.withdrawDialog().open())) return;
    this.notice.set(null);
    const failed = await this.store.save({ profile: { privacy: { dataProcessingAccepted: false } } });
    if (!failed) {
      this.editing.set(false);
      this.notice.set('Has retirado el consentimiento: hemos borrado tu documento.');
    }
  }
}
