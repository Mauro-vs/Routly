import { ChangeDetectionStrategy, Component, inject } from '@angular/core';
import { RouterLink } from '@angular/router';

import { IMAGE_OWNERS, Image, ImageOwnerType, imageOwnerPath } from '../../../../core/models/image.model';
import { PhotoCredit, creditFor } from '../../../../core/photos/photo-credit';
import { IconComponent } from '../../../../shared/components/icon/icon.component';
import { ListPageComponent } from '../../../../shared/components/list-page/list-page.component';
import { SkeletonComponent } from '../../../../shared/components/skeleton/skeleton.component';
import { RowActionsComponent } from '../../../../shared/components/row-actions/row-actions.component';
import { StatusToggleComponent } from '../../../../shared/components/status-toggle/status-toggle.component';
import { EntityListPage } from '../../../../shared/pages/entity-list-page';
import { ListFilter, ListSort } from '../../../../shared/utils/search';
import { photoAt } from '../../../../shared/utils/photo-src';
import { ImagesStore } from '../../services/images.store';

/**
 * Todas las imágenes del panel, de cualquier dueño, en una rejilla con su texto alternativo y su
 * crédito (las del seed). Se crean desde la galería de su
 * dueño; aquí se revisan, se editan y se eliminan. El dueño se enlaza por su `_id`
 * (la API no trae su nombre: propuesta en NOTES.md).
 */
@Component({
  selector: 'app-images-list',
  imports: [
    RouterLink,
    IconComponent,
    ListPageComponent,
    RowActionsComponent,
    SkeletonComponent,
    StatusToggleComponent,
  ],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './images-list.component.html',
  styleUrl: './images-list.component.css',
})
export class ImagesListComponent extends EntityListPage<Image> {
  protected readonly store = inject(ImagesStore);
  protected override readonly sorts: readonly ListSort[] = [
    { value: 'recientes', label: 'Más recientes', sort: '-createdAt' },
  ];
  protected override readonly listFilters: readonly ListFilter[] = [
    {
      param: 'dueno',
      label: 'Filtrar por tipo de dueño',
      allLabel: 'De todo',
      options: () =>
        (Object.keys(IMAGE_OWNERS) as ImageOwnerType[]).map((value) => ({ value, label: IMAGE_OWNERS[value].label })),
      toApi: (ownerType) => ({ ownerType }),
    },
  ];
  protected readonly owners = IMAGE_OWNERS;
  protected readonly ownerPath = imageOwnerPath;
  protected readonly placeholders = Array.from({ length: this.pageSize }, (_, index) => index);

  protected small(url: string): string {
    return photoAt(url, 640);
  }

  protected credit(image: Image): PhotoCredit | null {
    return creditFor(image.url);
  }
}
