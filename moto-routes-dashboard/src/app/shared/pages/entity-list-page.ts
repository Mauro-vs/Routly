import { Directive, OnInit, computed, effect, inject, linkedSignal, signal, untracked } from '@angular/core';
import { ActivatedRoute, Router } from '@angular/router';

import { BaseRecord } from '../../core/models/entity.model';
import { ListQuery } from '../../core/models/list-query.model';
import { EntityStore, StatusFilter } from '../../core/services/entity.store';
import { NotificationService } from '../../core/services/notification.service';
import { StatusCounts } from '../components/list-page/list-page.component';
import { agree, countLabel } from '../utils/labels';
import { ListFilter, ListSort } from '../utils/search';

/** Parámetros de la URL con el estado del listado: `?estado=inactive&pagina=2`. */
const STATUS_PARAM = 'estado';
const PAGE_PARAM = 'pagina';
const QUERY_PARAM = 'q';
const SORT_PARAM = 'orden';

/** Registros por página. */
const PAGE_SIZE = 12;
/** Lo que se espera a que se deje de escribir antes de buscar. */
const SEARCH_DELAY = 300;

function readStatus(value: string | null): StatusFilter | null {
  return value === 'active' || value === 'inactive' || value === 'all' ? value : null;
}

/**
 * Base de los listados de las colecciones. Cada página del listado se la pide a la API con
 * sus query params (`?q=&status=&sort=&page=&limit=`): la búsqueda, el filtro por estado, el
 * orden y la paginación los hace el servidor. Las acciones de cada fila van al store. Cada
 * página declara su `store`, sus columnas, sus celdas y sus órdenes (`sorts`).
 *
 * La búsqueda, el orden, los filtros y la página van en la URL: se pueden enlazar y sobreviven
 * a una recarga. Sin parámetros se usa el filtro por estado que ya tenía el store, así se
 * conserva al volver del detalle. Los filtros propios de cada colección (la dificultad, el
 * rol...) los declara su página en `listFilters`.
 */
@Directive()
export abstract class EntityListPage<T extends BaseRecord> implements OnInit {
  protected abstract readonly store: EntityStore<T, unknown>;

  private readonly router = inject(Router);
  private readonly route = inject(ActivatedRoute);
  private readonly notifications = inject(NotificationService);

  /** Lo que se escribe en el buscador. */
  protected readonly query = signal('');
  /** Lo que se busca: el texto del buscador cuando se deja de escribir. */
  private readonly searchTerm = signal('');
  /**
   * Las formas de ordenar, con el `sort` de la API. La primera es la de por defecto. Por
   * defecto, las más recientes y por nombre (`nameSort`).
   */
  protected readonly sorts: readonly ListSort[] = [
    { value: 'recientes', label: 'Más recientes', sort: '-createdAt' },
    { value: 'nombre', label: 'Nombre (A-Z)', sort: this.nameSort() },
  ];
  protected readonly sort = signal('');
  /** Los filtros propios de la colección. Por defecto, ninguno. */
  protected readonly listFilters: readonly ListFilter[] = [];
  /** El valor elegido de cada filtro, por su `param`. Sin valor, sin filtrar. */
  protected readonly filterValues = signal<Readonly<Record<string, string>>>({});
  protected readonly pageSize = PAGE_SIZE;
  /** La página, desde 1. Vuelve a la primera al cambiar un filtro, la búsqueda o el orden. */
  protected readonly page = linkedSignal<string, number>({
    source: () => [this.store.status(), this.searchTerm(), this.sort(), JSON.stringify(this.filterValues())].join('|'),
    computation: (key, previous) => (previous && previous.source === key ? previous.value : 1),
  });

  /** La página que se ve, tal como la devuelve la API. */
  protected readonly rows = computed(() => this.store.page());

  /** Cuántos hay de cada estado en la colección (`X-Total-Count`), para el filtro. */
  protected readonly counts = computed<StatusCounts>(
    () => this.store.counts() ?? { all: 0, active: 0, inactive: 0 },
  );
  /** Ya hay datos para juzgar si el listado está vacío. */
  protected readonly listLoaded = computed(() => this.store.pageLoaded() && this.store.counts() !== null);
  /** Primera carga en curso: se pintan los skeletons. Las recargas no los muestran. */
  protected readonly showSkeleton = computed(() => !this.store.pageLoaded() && !this.store.pageError());
  /** Llega otra página: se sigue viendo la que había, atenuada, con la barra de carga. */
  protected readonly refreshing = computed(() => this.store.pageLoaded() && this.store.pageLoading());
  /** El error de la carga (o null): las páginas compartidas cuentan con él el motivo. */
  protected readonly loadFailed = computed(
    () => (!this.store.pageLoaded() && !this.store.pageLoading() && this.store.pageError()) || null,
  );

  /** Las filas marcadas, por su `_id`. */
  protected readonly selection = signal<ReadonlySet<string> | null>(new Set());
  /** Solo las que se ven: al cambiar de página o de filtro, lo marcado antes ya no cuenta. */
  protected readonly selectedRows = computed(() => this.rows().filter((row) => this.selection()?.has(row._id)));
  protected readonly bulkBusy = signal(false);

  protected readonly rowKey = (row: T): string => row._id;
  protected readonly rowLabel = (row: T): string => this.store.displayName(row);
  protected readonly isInactive = (row: T): boolean => !row.isActive;

  /** Los query params de la API de los filtros elegidos. */
  private readonly apiFilters = computed(() => {
    const values = this.filterValues();
    return Object.assign(
      {},
      ...this.listFilters.filter((filter) => values[filter.param]).map((filter) => filter.toApi(values[filter.param])),
    ) as Readonly<Record<string, string>>;
  });

  /** Lo que se le pide a la API. */
  private readonly listQuery = computed<ListQuery>(() => {
    const status = this.store.status();
    return {
      q: this.searchTerm() || undefined,
      status: status === 'all' ? undefined : status,
      sort: this.sorts.find((option) => option.value === this.sort())?.sort,
      page: this.page(),
      limit: PAGE_SIZE,
      filters: this.apiFilters(),
    };
  });
  /** Hasta leer la URL no se pide nada: la primera petición ya lleva sus parámetros. */
  private readonly ready = signal(false);

  constructor() {
    // El buscador espera a que se deje de escribir. Si la petición anterior no ha vuelto,
    // el store la cancela.
    effect((onCleanup) => {
      const text = this.query().trim();
      if (text === untracked(this.searchTerm)) return;
      const timer = setTimeout(() => this.searchTerm.set(text), SEARCH_DELAY);
      onCleanup(() => clearTimeout(timer));
    });

    // Cada cambio de filtro, búsqueda, orden o página pide su página a la API.
    effect(() => {
      if (!this.ready()) return;
      const query = this.listQuery();
      untracked(() => this.store.loadPage(query));
    });

    // Una página que ya no existe (se han borrado registros, o la URL pedía la 9 de 3):
    // se pasa a la última que hay.
    effect(() => {
      if (!this.ready() || !this.store.pageLoaded() || this.store.pageLoading()) return;
      const last = Math.max(1, Math.ceil(this.store.pageTotal() / PAGE_SIZE));
      if (untracked(this.page) > last) this.page.set(last);
    });

    // El estado del listado se refleja en la URL, sin añadir entradas al historial.
    effect(() => {
      if (!this.ready()) return;
      const status = this.store.status();
      const page = this.page();
      const query = this.searchTerm();
      const sort = this.sort();
      const values = this.filterValues();
      untracked(() => {
        void this.router.navigate([], {
          relativeTo: this.route,
          queryParams: {
            [STATUS_PARAM]: status === 'all' ? null : status,
            [PAGE_PARAM]: page > 1 ? page : null,
            [QUERY_PARAM]: query || null,
            [SORT_PARAM]: sort && sort !== this.sorts[0]?.value ? sort : null,
            ...Object.fromEntries(this.listFilters.map((filter) => [filter.param, values[filter.param] || null])),
          },
          queryParamsHandling: 'merge',
          replaceUrl: true,
        });
      });
    });
  }

  ngOnInit(): void {
    const params = this.route.snapshot.queryParamMap;
    const status = readStatus(params.get(STATUS_PARAM));
    if (status) this.store.status.set(status);
    const query = (params.get(QUERY_PARAM) ?? '').trim();
    this.query.set(query);
    this.searchTerm.set(query);
    const sort = params.get(SORT_PARAM);
    this.sort.set(this.sorts.some((option) => option.value === sort) ? (sort as string) : (this.sorts[0]?.value ?? ''));
    // Un valor que no existe llega a la API, que responde con un 400 que se ve en el listado
    this.filterValues.set(
      Object.fromEntries(
        this.listFilters
          .map((filter) => [filter.param, (params.get(filter.param) ?? '').trim()] as const)
          .filter(([, value]) => value !== ''),
      ),
    );
    // La página, después del resto: cambiarlos la devuelve a la 1.
    const page = Number(params.get(PAGE_PARAM));
    if (Number.isInteger(page) && page > 1) {
      this.page();
      this.page.set(page);
    }
    this.ready.set(true);

    // Los contadores del filtro y del menú.
    void this.store.loadCounts();
    // Para el contador del acceso a la papelera.
    void this.store.loadDeleted();
  }

  protected reload(): void {
    this.store.reloadPage();
    void this.store.loadCounts();
  }

  protected setStatus(status: StatusFilter): void {
    this.store.setStatus(status);
  }

  /** Elige un valor de un filtro; vacío, deja de filtrar. */
  protected setFilter({ param, value }: { param: string; value: string }): void {
    this.filterValues.update((values) => {
      const { [param]: _previous, ...rest } = values;
      return value ? { ...rest, [param]: value } : rest;
    });
  }

  /** Quita todos los filtros propios (no la búsqueda ni el estado). */
  protected clearFilters(): void {
    this.filterValues.set({});
  }

  protected setActive(row: T, isActive: boolean): void {
    void this.store.setActive(row, isActive);
  }

  protected remove(row: T): void {
    void this.store.confirmAndRemove(row);
  }

  /**
   * Activa o desactiva las marcadas, una detrás de otra, con la misma llamada que su interruptor. Las
   * que ya están así o no se dejan (tu propia cuenta, un rol base) se saltan.
   */
  protected async setSelectedActive(isActive: boolean): Promise<void> {
    const rows = this.selectedRows().filter((row) => row.isActive !== isActive && this.canToggle(row));
    const done = await this.forEachRow(rows, (row) => this.store.setActive(row, isActive));
    const verb = isActive ? 'activ' : 'desactiv';
    this.reportBulk(done, verb);
  }

  /** Elimina las marcadas, con una sola confirmación. Se pueden restaurar desde la papelera. */
  protected async removeSelected(): Promise<void> {
    const rows = this.selectedRows().filter((row) => this.canRemove(row));
    if (rows.length === 0) return this.reportBulk(0, 'elimin');
    const confirmed = await this.notifications.confirm({
      title: `¿Eliminar ${countLabel(rows.length, this.store.labels)}?`,
      text: 'Pasan a la papelera. Desde allí se pueden restaurar.',
      confirmText: 'Eliminar',
      danger: true,
    });
    if (!confirmed) return;
    this.reportBulk(await this.forEachRow(rows, (row) => this.store.remove(row)), 'elimin');
  }

  protected clearSelection(): void {
    this.selection.set(new Set());
  }

  /** Si la API deja activar o desactivar este registro. */
  protected canToggle(_row: T): boolean {
    return true;
  }

  /** Si la API deja eliminarlo. */
  protected canRemove(_row: T): boolean {
    return true;
  }

  /** Cuántas han salido bien. De cada fallo ya avisa el store. */
  private async forEachRow(rows: readonly T[], action: (row: T) => Promise<{ ok: boolean }>): Promise<number> {
    this.bulkBusy.set(true);
    let done = 0;
    for (const row of rows) if ((await action(row)).ok) done++;
    this.bulkBusy.set(false);
    return done;
  }

  private reportBulk(done: number, verb: string): void {
    const { labels } = this.store;
    if (done === 0) {
      void this.notifications.warning(`No había ${agree(labels.gender, 'ninguna', 'ninguno')} que cambiar.`);
      return;
    }
    this.clearSelection();
    void this.notifications.success(`${countLabel(done, labels)} ${verb}${agree(labels.gender, 'ada', 'ado')}${done === 1 ? '' : 's'}.`);
  }

  protected name(row: T): string {
    return this.store.displayName(row);
  }

  /** El campo de la API para "Nombre (A-Z)". Cada colección dice el suyo: `title`, `city`... */
  protected nameSort(): string {
    return 'name';
  }
}
