import {
  ChangeDetectionStrategy,
  Component,
  ElementRef,
  computed,
  effect,
  inject,
  signal,
  viewChild,
} from '@angular/core';
import { Router } from '@angular/router';

import { GlobalSearchService, SearchGroup, SearchGroupId, SearchHit } from '../../../core/services/global-search.service';
import { IconComponent } from '../../../shared/components/icon/icon.component';
import { MonogramComponent } from '../../../shared/components/monogram/monogram.component';
import { ThumbComponent } from '../../../shared/components/thumb/thumb.component';

/** Lo que se espera a que se deje de escribir, y desde cuántas letras se busca. */
const DELAY = 250;
const MIN_LENGTH = 2;

const GROUP_LABELS: Record<SearchGroupId, string> = {
  routes: 'Rutas',
  experiences: 'Experiencias',
  users: 'Usuarios',
  sales: 'Ventas',
};

/**
 * El buscador del panel (Ctrl+K): un diálogo con un campo y los resultados por sección. El foco se
 * queda en el campo: las flechas eligen, Intro abre y Esc cierra.
 */
@Component({
  selector: 'app-search-palette',
  imports: [IconComponent, MonogramComponent, ThumbComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './search-palette.component.html',
  styleUrl: './search-palette.component.css',
  host: { '(document:keydown)': 'onShortcut($event)' },
})
export class SearchPaletteComponent {
  private readonly api = inject(GlobalSearchService);
  private readonly router = inject(Router);
  private readonly dialog = viewChild.required<ElementRef<HTMLDialogElement>>('dialog');

  protected readonly labels = GROUP_LABELS;
  protected readonly query = signal('');
  private readonly term = computed(() => this.query().trim());
  protected readonly ready = computed(() => this.term().length >= MIN_LENGTH);
  protected readonly loading = signal(false);
  protected readonly groups = signal<readonly SearchGroup[]>([]);
  protected readonly visible = computed(() => this.groups().filter((group) => group.hits.length > 0));
  protected readonly failed = computed(() => this.groups().filter((group) => group.failed).map((group) => GROUP_LABELS[group.id]));
  private readonly hits = computed(() => this.visible().flatMap((group) => group.hits));
  private readonly index = signal(0);
  protected readonly activeId = computed(() => this.hits()[this.index()]?.id ?? null);

  /** Lo que se anuncia: cuántos hay, o que no hay. */
  protected readonly status = computed(() => {
    if (!this.ready()) return 'Escribe al menos dos letras.';
    if (this.loading()) return 'Buscando…';
    const count = this.hits().length;
    if (count === 0) return `Nada para «${this.term()}».`;
    return count === 1 ? '1 resultado' : `${count} resultados`;
  });

  constructor() {
    effect((onCleanup) => {
      const term = this.term();
      if (!this.ready()) {
        this.groups.set([]);
        this.loading.set(false);
        return;
      }
      this.loading.set(true);
      let stale = false;
      const timer = setTimeout(async () => {
        const groups = await this.api.search(term);
        // Se ha seguido escribiendo: esta respuesta ya no vale
        if (stale) return;
        this.groups.set(groups);
        this.index.set(0);
        this.loading.set(false);
      }, DELAY);
      onCleanup(() => {
        stale = true;
        clearTimeout(timer);
      });
    });
  }

  open(): void {
    const dialog = this.dialog().nativeElement;
    if (!dialog.open) dialog.showModal();
  }

  protected close(): void {
    this.dialog().nativeElement.close();
  }

  protected onShortcut(event: KeyboardEvent): void {
    if (!(event.ctrlKey || event.metaKey) || event.altKey || event.shiftKey || event.key.toLowerCase() !== 'k') return;
    // Con otro diálogo abierto (una confirmación, el visor de fotos) no se abre encima
    const other = document.querySelector('dialog[open], .swal2-container.swal2-backdrop-show');
    if (other && other !== this.dialog().nativeElement) return;
    event.preventDefault();
    if (this.dialog().nativeElement.open) this.close();
    else this.open();
  }

  protected onKey(event: KeyboardEvent): void {
    const count = this.hits().length;
    if (event.key === 'Enter') {
      event.preventDefault();
      const hit = this.hits()[this.index()];
      if (hit) this.go(hit);
    } else if ((event.key === 'ArrowDown' || event.key === 'ArrowUp') && count > 0) {
      event.preventDefault();
      this.index.update((index) => (index + (event.key === 'ArrowDown' ? 1 : -1) + count) % count);
      const id = this.activeId();
      queueMicrotask(() => document.getElementById(`hit-${id}`)?.scrollIntoView({ block: 'nearest' }));
    }
  }

  protected go(hit: SearchHit): void {
    this.close();
    void this.router.navigate(hit.path);
  }

  protected reset(): void {
    this.query.set('');
  }

  // Pulsar fuera (en el fondo del diálogo) cierra
  protected onBackdrop(event: MouseEvent): void {
    if (event.target === this.dialog().nativeElement) this.close();
  }
}
