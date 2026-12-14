import { ChangeDetectionStrategy, Component, computed, input, output } from '@angular/core';

import { CollectionLabels, agree, countLabel } from '../../../utils/labels';
import { IconComponent } from '../../icon/icon.component';

/**
 * Lo que se puede hacer con las filas marcadas de un listado: las mismas acciones que tiene cada
 * fila. Va pegada abajo mientras hay alguna marcada.
 */
@Component({
  selector: 'ui-bulk-bar',
  imports: [IconComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './bulk-bar.component.html',
  styleUrl: './bulk-bar.component.css',
})
export class BulkBarComponent {
  readonly count = input.required<number>();
  readonly labels = input.required<CollectionLabels>();
  readonly busy = input(false);
  readonly activate = output<boolean>();
  readonly remove = output<void>();
  readonly clear = output<void>();

  protected readonly text = computed(() => {
    const picked = agree(this.labels().gender, 'seleccionada', 'seleccionado');
    return `${countLabel(this.count(), this.labels())} ${picked}${this.count() === 1 ? '' : 's'}`;
  });
}
