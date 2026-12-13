import { ChangeDetectionStrategy, Component, computed, input } from '@angular/core';

import { BikeDetail, GuideBike } from '../../../../core/api/shop.models';
import { creditFor, creditLabel } from '../../../../core/photos/photo-credit';
import { PHOTO_CREDITS } from '../../../../core/photos/photo-credits';
import { IconComponent } from '../../../../shared/ui/icon/icon.component';
import { PhotoComponent } from '../../../../shared/ui/photo/photo.component';
import { plural } from '../../../../shared/utils/shop-format';

/**
 * La moto del guía: su foto (con el crédito, que en las de Wikimedia es obligatorio), la marca, el
 * modelo y sus cifras. El apodo y lo que lleva montado llegan después, con su ficha (`detail`).
 */
@Component({
  selector: 'app-guide-bike',
  imports: [IconComponent, PhotoComponent],
  changeDetection: ChangeDetectionStrategy.OnPush,
  templateUrl: './guide-bike.component.html',
  styleUrl: './guide-bike.component.css',
})
export class GuideBikeComponent {
  readonly bike = input.required<GuideBike>();
  readonly detail = input<BikeDetail | null>(null);

  protected readonly name = computed(() => [this.bike().brand, this.bike().model, this.bike().version].filter(Boolean).join(' '));
  protected readonly facts = computed(() => {
    const { cc, hp, license } = this.bike();
    const year = this.detail()?.year;
    return [year && String(year), cc && `${cc} cc`, hp && plural(hp, 'caballo', 'caballos'), license && `Carnet ${license}`].filter(Boolean);
  });
  protected readonly modifications = computed(() => this.detail()?.modifications ?? []);
  protected readonly credit = computed(() => {
    const credit = creditFor(this.bike().coverImage?.url, PHOTO_CREDITS);
    return credit && creditLabel(credit);
  });
}
