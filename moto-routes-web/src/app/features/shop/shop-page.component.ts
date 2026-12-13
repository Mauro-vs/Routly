import { ChangeDetectionStrategy, Component, computed, inject, signal } from '@angular/core';
import { takeUntilDestroyed } from '@angular/core/rxjs-interop';
import { ActivatedRoute } from '@angular/router';

import { photoById } from '../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../core/photos/photo-credits';
import { ActiveFiltersComponent } from '../../shared/ui/active-filters/active-filters.component';
import { IconComponent } from '../../shared/ui/icon/icon.component';
import { sceneFor } from '../../shared/ui/photo/landscape';
import { PhotoComponent } from '../../shared/ui/photo/photo.component';
import { PagerComponent } from '../../shared/ui/pager/pager.component';
import { PriceRange } from '../../shared/ui/price-range/price-range.component';
import { RoadClosedComponent } from '../../shared/ui/road-closed/road-closed.component';
import { SearchBoxComponent } from '../../shared/ui/search-box/search-box.component';
import { plural } from '../../shared/utils/shop-format';
import { CardLayout } from './components/experience-card/experience-card.component';
import { ExperienceListComponent } from './components/experience-list/experience-list.component';
import { FilterSheetComponent } from './components/filter-sheet/filter-sheet.component';
import { GantryPlate, ShopGantryComponent } from './components/shop-gantry/shop-gantry.component';
import { DIFFICULTIES, SORTS, SortKey } from './shop-query';
import { ShopStore } from './shop.store';

/** Donde se recuerda si se prefiere la rejilla o la lista: es del navegador, no de la URL */
const LAYOUT_KEY = 'routly.shop-layout';

/**
 * El Shop (modo Operate): encontrar y elegir rápido. Arriba, sobre la foto del tipo de carretera
 * elegido, el pórtico con los filtros y la búsqueda; a la izquierda, los filtros finos (en el móvil,
 * la búsqueda y una hoja con todos); y los resultados: cuántos hay, los filtros puestos, el orden,
 * las tarjetas (en rejilla o en lista) y la paginación. Todo sale de la URL a través de ShopStore.
 * Contrato de dirección: .impeccable/surfaces/moto-routes-web-src-app-features-shop.md
 */
@Component({
  selector: 'app-shop-page',
  imports: [
    ShopGantryComponent,
    FilterSheetComponent,
    ExperienceListComponent,
    ActiveFiltersComponent,
    PagerComponent,
    SearchBoxComponent,
    PhotoComponent,
    RoadClosedComponent,
    IconComponent,
  ],
  providers: [ShopStore],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './shop-page.component.html',
  styleUrl: './shop-page.component.css',
})
export class ShopPageComponent {
  protected readonly store = inject(ShopStore);

  protected readonly difficulties = Object.entries(DIFFICULTIES).map(([value, { label }]) => ({ value, label }));
  /** El rango del slider, desde la URL. Un computed: el mismo objeto mientras no cambie */
  protected readonly price = computed<PriceRange>(() => ({ min: this.store.query().priceMin, max: this.store.query().priceMax }));
  protected readonly sorts = (Object.keys(SORTS) as SortKey[]).map((value) => ({ value, label: SORTS[value].label }));

  protected readonly layout = signal<CardLayout>(storedLayout());

  /** La foto de la cabecera: la del tipo de carretera elegido, o una carretera cualquiera */
  protected readonly backdrop = computed(() => {
    const category = this.store.categories().find(({ slug }) => slug === this.store.query().category);
    return {
      url: category?.coverImage?.url ?? photoById('curvas-montana', PHOTO_CREDITS).url,
      seed: category?.slug ?? 'routly',
      scene: sceneFor(category?.name) ?? ('pass' as const),
    };
  });

  /** Las tres placas del pórtico: tipo de carretera, destino y guía */
  protected readonly plates = computed<GantryPlate[]>(() => {
    const query = this.store.query();
    return [
      {
        key: 'category',
        label: 'Carretera',
        allLabel: 'Cualquiera',
        value: query.category,
        options: this.store.categories().map((c) => ({ value: c.slug, label: c.name, count: c.experienceCount })),
      },
      {
        key: 'location',
        label: 'Destino',
        allLabel: 'Cualquiera',
        value: query.location,
        options: this.store.locations().map((l) => ({ value: l.slug, label: l.city, count: l.experienceCount })),
      },
      {
        key: 'host',
        label: 'Guía',
        allLabel: 'Cualquiera',
        value: query.host,
        options: this.store.hosts().map((h) => ({ value: h.slug, label: h.name, count: h.experienceCount })),
      },
    ];
  });

  /** Los filtros de la columna: los que no están en el pórtico */
  protected readonly finePlates = computed<GantryPlate[]>(() => [
    {
      key: 'difficulty',
      label: 'Dificultad',
      allLabel: 'Cualquiera',
      value: this.store.query().difficulty,
      options: this.difficulties,
    },
  ]);

  /** En la hoja del móvil, todos */
  protected readonly sheetPlates = computed<GantryPlate[]>(() => [...this.plates(), ...this.finePlates()]);

  /** Filtros puestos sin contar la búsqueda (que se ve en su campo) */
  protected readonly filterCount = computed(() => this.store.activeFilters().filter((filter) => filter.key !== 'buscar').length);

  protected readonly filtersLabel = computed(() =>
    this.filterCount() > 0 ? `Filtros, ${plural(this.filterCount(), 'puesto', 'puestos')}` : 'Filtros',
  );

  protected readonly countLabel = computed(() =>
    this.store.loadedOnce() ? plural(this.store.total(), 'experiencia', 'experiencias') : 'Buscando experiencias…',
  );

  protected readonly sheetLabel = computed(() =>
    this.store.status() === 'loading' ? 'Buscando…' : `Ver ${plural(this.store.total(), 'experiencia', 'experiencias')}`,
  );

  // Solo los órdenes que existen: el valor vacío es el de por defecto
  protected setSort(value: string): void {
    this.store.setSort(value in SORTS ? (value as SortKey) : null);
  }

  protected setLayout(layout: CardLayout): void {
    this.layout.set(layout);
    try {
      localStorage.setItem(LAYOUT_KEY, layout);
    } catch {
      // Sin almacenamiento (modo privado): vale para esta visita
    }
  }

  constructor() {
    this.store.loadFacets();
    // La URL manda: cada cambio (un filtro, atrás, un enlace del Home) vuelve a pedir
    inject(ActivatedRoute)
      .queryParamMap.pipe(takeUntilDestroyed())
      .subscribe((params) => this.store.sync(params));
  }
}

function storedLayout(): CardLayout {
  try {
    return localStorage.getItem(LAYOUT_KEY) === 'row' ? 'row' : 'grid';
  } catch {
    return 'grid';
  }
}
