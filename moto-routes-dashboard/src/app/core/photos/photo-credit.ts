import { PHOTO_CREDITS } from './photo-credits';

/** El crédito de una foto: "Foto: Autor · Unsplash" y la página de donde sale. */
export interface PhotoCredit {
  readonly text: string;
  readonly href: string;
}

/** El crédito de la foto que se sirve en esa URL (a cualquier ancho), o null si no es una del seed. */
export function creditFor(url: string | null | undefined): PhotoCredit | null {
  return (url && PHOTO_CREDITS[url.split('?')[0] ?? '']) || null;
}
