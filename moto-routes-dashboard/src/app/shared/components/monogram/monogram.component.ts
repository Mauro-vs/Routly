import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { initials } from '../../utils/initials';

/**
 * Las iniciales de una persona, con el corte del logo como un dorsal (el mismo que el menú del
 * usuario). Es decorativo: el nombre va escrito al lado, así que las letras se pintan con CSS y no
 * están en el texto de la página. Su tamaño se ajusta con font-size.
 */
@Component({
  selector: 'ui-monogram',
  changeDetection: ChangeDetectionStrategy.OnPush,
  template: '',
  styleUrl: './monogram.component.css',
  host: { 'aria-hidden': 'true', '[attr.data-initials]': 'letters()' },
})
export class MonogramComponent {
  readonly name = input.required<string>();

  protected readonly letters = computed(() => initials(this.name()));
}
