// npm run photos:credits: copia los créditos de las fotos del seed (moto-routes-api/src/data/photos.js)
// a la web, como datos estáticos (moto-routes-web/src/app/core/photos/photo-credits.ts). Con ellos la
// web pinta la página /creditos y busca el crédito de una foto por su URL, sin pedírselo a la API.
// Vuelve a ejecutarlo cada vez que cambie photos.js.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./lib.mjs";

const source = path.join(ROOT, "moto-routes-api/src/data/photos.js");
const target = path.join(ROOT, "moto-routes-web/src/app/core/photos/photo-credits.ts");

const { PHOTOS, HOME_HERO, photoUrl } = await import(pathToFileURL(source).href);

const credits = Object.entries(PHOTOS).map(([id, photo]) => ({
  id,
  // Lo que tienen en común todas las URLs de la foto, pidas el ancho que pidas: la URL sin parámetros
  match: photoUrl(id, 1).split("?")[0],
  url: photoUrl(id, 1600),
  source: photo.source,
  author: photo.author,
  authorUrl: photo.authorUrl,
  page: photo.page,
  license: photo.license,
  licenseUrl: photo.licenseUrl,
  place: photo.place,
  alt: photo.alt,
  generic: photo.generic === true,
}));

const content = `// Generado por \`npm run photos:credits\` desde moto-routes-api/src/data/photos.js: no lo edites a mano.
import { PhotoCredit } from './photo-credit';

export const HOME_HERO_ID = ${JSON.stringify(HOME_HERO)};

export const PHOTO_CREDITS: readonly PhotoCredit[] = ${JSON.stringify(credits, null, 2)};
`;

await writeFile(target, content);
console.log(`${credits.length} créditos en ${path.relative(ROOT, target)}`);
