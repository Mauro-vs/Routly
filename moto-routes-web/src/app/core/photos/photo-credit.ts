/** El crédito de una foto del seed (de moto-routes-api/src/data/photos.js, vía photo-credits.ts). */
export interface PhotoCredit {
  readonly id: string;
  /** La URL de la foto sin parámetros: cualquier ancho de la misma foto empieza así. */
  readonly match: string;
  /** La foto a 1600 px. */
  readonly url: string;
  readonly source: 'unsplash' | 'wikimedia';
  readonly author: string;
  readonly authorUrl: string | null;
  /** La página de la foto en su fuente. */
  readonly page: string;
  readonly license: string;
  readonly licenseUrl: string;
  /** El sitio que enseña (null en las motos). */
  readonly place: string | null;
  readonly alt: string;
  /** No enseña el sitio de ninguna ruta: nunca va de portada. */
  readonly generic: boolean;
}

/** Lo que pinta ui-photo como crédito: "Foto: Autor · Fuente", con enlace a la página de la foto. */
export interface PhotoCreditLabel {
  readonly text: string;
  readonly href: string | null;
}

const SOURCE_NAMES: Record<PhotoCredit['source'], string> = { unsplash: 'Unsplash', wikimedia: 'Wikimedia Commons' };

/** El crédito de la foto que se sirve en esa URL, o null si no es una foto del seed. */
export function creditFor(url: string | null | undefined, credits: readonly PhotoCredit[]): PhotoCredit | null {
  if (!url) return null;
  const base = url.split('?')[0];
  return credits.find((credit) => credit.match === base) ?? null;
}

/** La foto con ese id, para las que pone la propia web (el hero, la banda final). Si no está, es un error nuestro. */
export function photoById(id: string, credits: readonly PhotoCredit[]): PhotoCredit {
  const photo = credits.find((credit) => credit.id === id);
  if (!photo) throw new Error(`Unknown photo: ${id}`);
  return photo;
}

/** El texto del crédito: "Foto: Autor · Unsplash" (las de Wikimedia, con su licencia). */
export function creditLabel(credit: PhotoCredit): PhotoCreditLabel {
  const license = credit.source === 'wikimedia' ? ` · ${credit.license}` : '';
  return { text: `Foto: ${credit.author} · ${SOURCE_NAMES[credit.source]}${license}`, href: credit.page };
}
