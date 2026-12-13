/** El parámetro del ancho en cada CDN que sabe dar la foto a otro tamaño. */
function widthParam(url: URL): string | null {
  if (url.hostname === 'images.unsplash.com') return 'w';
  if (url.hostname === 'commons.wikimedia.org' && url.pathname.startsWith('/wiki/Special:FilePath/')) return 'width';
  return null;
}

/** Por encima de 1920, Wikimedia sirve el original: varios MB y, a menudo, un 429. */
const WIKIMEDIA_MAX_WIDTH = 1920;

/**
 * La misma foto a otro ancho, si su servidor sabe darla (las del seed); si no, la URL tal cual.
 * Para miniaturas: una lista no tiene por qué bajar fotos de 1600 px.
 */
export function photoAt(src: string, width: number): string {
  let url: URL;
  try {
    url = new URL(src);
  } catch {
    return src;
  }
  const param = widthParam(url);
  if (!param) return src;
  url.searchParams.set(param, String(param === 'width' ? Math.min(width, WIKIMEDIA_MAX_WIDTH) : width));
  return url.href;
}

/** El srcset a esos anchos, o null si el servidor no cambia el tamaño. */
export function srcsetFor(src: string, widths: readonly number[]): string | null {
  if (photoAt(src, 1) === src) return null;
  return widths.map((width) => `${photoAt(src, width)} ${width}w`).join(', ');
}
