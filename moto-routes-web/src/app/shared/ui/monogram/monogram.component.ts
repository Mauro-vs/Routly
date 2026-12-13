import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { initials } from '../../utils/initials';

/**
 * Las iniciales de una persona sobre el color de la marca: en Routly nadie lleva la cara de otro.
 * Es decorativo (el nombre va escrito al lado), así que las letras se pintan con CSS y no están en
 * el texto de la página. Mide 2.5em: su tamaño se ajusta con font-size.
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
