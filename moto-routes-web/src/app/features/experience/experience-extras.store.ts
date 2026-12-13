import { DestroyRef, Injectable, inject, signal } from '@angular/core';

import { BIKES_URL, ApiService, SHOP_URL } from '../../core/api/api.service';
import { BikeDetail, ShopExperience, ShopExperienceDetail, ShopPage } from '../../core/api/shop.models';

/** Cuántas parecidas se enseñan */
const RELATED_LIMIT = 3;

/**
 * Lo que completa el detalle y no es imprescindible: las experiencias parecidas (del mismo tipo de
 * carretera y, si faltan, del mismo destino) y la ficha de la moto del guía (su apodo y lo que lleva
 * montado). Se pide cuando la experiencia ya está en pantalla; si falla, la página se queda sin ello.
 */
@Injectable()
export class ExperienceExtrasStore {
  private readonly api = inject(ApiService);
  private controller: AbortController | null = null;

  readonly related = signal<ShopExperience[]>([]);
  readonly bike = signal<BikeDetail | null>(null);

  constructor() {
    inject(DestroyRef).onDestroy(() => this.controller?.abort());
  }

  /** Otra experiencia (o ninguna, mientras carga): se olvida lo de la anterior. */
  load(experience: ShopExperienceDetail | null): void {
    this.controller?.abort();
    this.related.set([]);
    this.bike.set(null);
    if (!experience) return;
    const { signal } = (this.controller = new AbortController());
    void this.loadRelated(experience, signal);
    if (experience.guideBike) void this.loadBike(experience.guideBike._id, signal);
  }

  private async loadRelated({ _id, route }: ShopExperienceDetail, signal: AbortSignal): Promise<void> {
    const find = async (filter: Record<string, string | undefined>): Promise<ShopExperience[]> => {
      if (Object.values(filter).some((value) => !value)) return [];
      // Una de más: entre ellas puede venir esta misma
      const { data } = await this.api.get<ShopPage<ShopExperience>>(`${SHOP_URL}/experiences`, { ...filter, limit: RELATED_LIMIT + 1 }, { signal });
      return data;
    };
    try {
      const same = await find({ category: route?.category?.slug });
      const pick = (list: ShopExperience[]) => list.filter((item) => item._id !== _id);
      let related = pick(same);
      if (related.length < RELATED_LIMIT) {
        const known = new Set(related.map((item) => item._id));
        const near = await find({ location: route?.endLocation?.slug ?? route?.startLocation?.slug });
        related = [...related, ...pick(near).filter((item) => !known.has(item._id))];
      }
      if (!signal.aborted) this.related.set(related.slice(0, RELATED_LIMIT));
    } catch {
      // Sin parecidas: la página está completa sin ellas
    }
  }

  private async loadBike(id: string, signal: AbortSignal): Promise<void> {
    try {
      const bike = await this.api.get<BikeDetail>(`${BIKES_URL}/${id}`, {}, { signal });
      if (!signal.aborted) this.bike.set(bike);
    } catch {
      // Se enseña con lo que ya trae la experiencia
    }
  }
}
