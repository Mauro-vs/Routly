import assert from "node:assert/strict";
import { test } from "node:test";
import { HOME_HERO, PHOTOS, photoUrl } from "./photos.js";

test("una foto de Unsplash se pide a su CDN con el ancho y los parámetros de imgix", () => {
  assert.equal(
    photoUrl("sa-calobra", 1600),
    "https://images.unsplash.com/photo-1504360018049-b4a46e46e50e?w=1600&q=75&fm=jpg&fit=crop&auto=format"
  );
});

test("una foto de Wikimedia se pide a Special:FilePath con el nombre del archivo codificado", () => {
  assert.equal(
    photoUrl("mt-07", 640),
    "https://commons.wikimedia.org/wiki/Special:FilePath/2021%20Black%20Yamaha%20MT-07.jpg?width=640"
  );
});

test("un id que no existe es un error, no una URL rota", () => {
  assert.throws(() => photoUrl("no-existe", 640), /Unknown photo/);
});

test("todas las fotos tienen autor, página, licencia y alt, y sus URLs son https absolutas", () => {
  for (const [id, photo] of Object.entries(PHOTOS)) {
    assert.ok(photo.author, `${id}: autor`);
    assert.match(photo.page, /^https:\/\//, `${id}: página`);
    assert.ok(photo.license && photo.licenseUrl, `${id}: licencia`);
    assert.ok(photo.alt, `${id}: alt`);
    assert.match(photoUrl(id, 1024), /^https:\/\/(images\.unsplash\.com|commons\.wikimedia\.org)\//, `${id}: url`);
  }
});

test("la foto del hero del Home existe y no es genérica", () => {
  assert.ok(PHOTOS[HOME_HERO]);
  assert.notEqual(PHOTOS[HOME_HERO].generic, true);
});
