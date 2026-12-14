// npm run photos:credits: copia los créditos de las fotos del seed (moto-routes-api/src/data/photos.js)
// a la web, como datos estáticos (moto-routes-web/src/app/core/photos/photo-credits.ts). Con ellos la
// web pinta la página /creditos y busca el crédito de una foto por su URL, sin pedírselo a la API.
// Al panel le da la foto del inicio de sesión (login-photo.ts) y solo el texto y el enlace de los créditos
// (photo-credits.ts), en moto-routes-dashboard/src/app/core/photos/.
// Vuelve a ejecutarlo cada vez que cambie photos.js.
import { writeFile } from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { ROOT } from "./lib.mjs";

const source = path.join(ROOT, "moto-routes-api/src/data/photos.js");
const target = path.join(ROOT, "moto-routes-web/src/app/core/photos/photo-credits.ts");

const panelTarget = path.join(ROOT, "moto-routes-dashboard/src/app/core/photos/login-photo.ts");
const panelCredits = path.join(ROOT, "moto-routes-dashboard/src/app/core/photos/photo-credits.ts");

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

const login = credits.find((credit) => credit.id === HOME_HERO);
const SOURCES = { unsplash: "Unsplash", wikimedia: "Wikimedia Commons" };
await writeFile(
  panelTarget,
  `// Generado por \`npm run photos:credits\` desde moto-routes-api/src/data/photos.js: no lo edites a mano.
/** La foto del inicio de sesión y su crédito. */
export const LOGIN_PHOTO = ${JSON.stringify({ url: login.url, place: login.place, credit: `Foto: ${login.author} · ${SOURCES[login.source]}`, page: login.page }, null, 2)};
`
);
const texts = Object.fromEntries(
  credits.map((credit) => [credit.match, { text: `Foto: ${credit.author} · ${SOURCES[credit.source]}`, href: credit.page }])
);
await writeFile(
  panelCredits,
  `// Generado por \`npm run photos:credits\` desde moto-routes-api/src/data/photos.js: no lo edites a mano.
import { PhotoCredit } from './photo-credit';

/** El crédito de cada foto del seed, por su URL sin parámetros. */
export const PHOTO_CREDITS: Readonly<Record<string, PhotoCredit>> = ${JSON.stringify(texts, null, 2)};
`
);
console.log(`Los créditos del panel en ${path.relative(ROOT, panelCredits)}`);
console.log(`La foto del login en ${path.relative(ROOT, panelTarget)}`);
