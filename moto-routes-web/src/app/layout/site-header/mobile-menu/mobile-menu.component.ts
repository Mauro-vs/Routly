import { ChangeDetectionStrategy, Component, ElementRef, inject, viewChild } from '@angular/core';
import { Router, RouterLink } from '@angular/router';

import { AuthStore } from '../../../core/auth/auth.store';
import { IconComponent } from '../../../shared/ui/icon/icon.component';

/**
 * El menú del móvil: un botón y una hoja lateral (<dialog>) con los enlaces de la cabecera y la
 * búsqueda. El <dialog> se encarga del foco (dentro al abrir, en el botón al cerrar) y de Escape.
 */
@Component({
  selector: 'app-mobile-menu',
  imports: [RouterLink, IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './mobile-menu.component.html',
  styleUrl: './mobile-menu.component.css',
})
export class MobileMenuComponent {
  protected readonly auth = inject(AuthStore);
  private readonly router = inject(Router);
  private readonly sheet = viewChild.required<ElementRef<HTMLDialogElement>>('sheet');

  protected open(): void {
    this.sheet().nativeElement.showModal();
  }

  protected close(): void {
    this.sheet().nativeElement.close();
  }

  /** Pulsar fuera de la hoja (el velo es del propio <dialog>) la cierra */
  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.sheet().nativeElement) this.close();
  }

  protected search(event: Event, value: string): void {
    event.preventDefault();
    const text = value.trim();
    this.close();
    void this.router.navigate(['/experiencias'], { queryParams: text ? { buscar: text } : {} });
  }
}
