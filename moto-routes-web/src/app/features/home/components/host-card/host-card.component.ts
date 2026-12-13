import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';
import { RouterLink } from '@angular/router';

import { MonogramComponent } from '../../../../shared/ui/monogram/monogram.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { plural } from '../../../../shared/utils/shop-format';

/** Un guía: la foto de su zona de portada, su monograma encima, quién es y cuántas experiencias lleva. */
@Component({
  selector: 'app-host-card',
  imports: [RouterLink, MonogramComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './host-card.component.html',
  styleUrl: './host-card.component.css',
})
export class HostCardComponent {
  readonly name = input.required<string>();
  readonly count = input.required<number>();
  readonly biography = input<string | null>(null);
  readonly photo = input<string | null>(null);
  readonly seed = input.required<string>();
  readonly link = input.required<string[]>();

  protected readonly countLabel = computed(() => plural(this.count(), 'experiencia', 'experiencias'));
}
