import assert from "node:assert/strict";
import { randomBytes } from "node:crypto";
import { test } from "node:test";
import { piiKeyFrom } from "../config/pii.js";
import { decrypt, encrypt } from "./crypto.js";

const key = randomBytes(32);

test("cifra y descifra; el mismo texto da un cifrado distinto cada vez (IV nuevo)", () => {
  const first = encrypt("12345678Z", key, "user-1");
  const second = encrypt("12345678Z", key, "user-1");
  assert.notEqual(first, second);
  assert.match(first, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.ok(!first.includes("12345678Z"));
  assert.equal(decrypt(first, key, "user-1"), "12345678Z");
  assert.equal(decrypt(second, key, "user-1"), "12345678Z");
});

test("con el tag, el cifrado o la clave cambiados no descifra", () => {
  const stored = encrypt("12345678Z", key, "user-1");
  const [iv, tag, data] = stored.split(".");
  const flip = (part) => Buffer.from(part, "base64url").map((byte, i) => (i === 0 ? byte ^ 1 : byte)).toString("base64url");

  assert.throws(() => decrypt([iv, flip(tag), data].join("."), key, "user-1"));
  assert.throws(() => decrypt([iv, tag, flip(data)].join("."), key, "user-1"));
  assert.throws(() => decrypt(stored, randomBytes(32), "user-1"));
  assert.throws(() => decrypt("no.es-un.cifrado", key, "user-1"));
});

test("atado a su usuario: con otro aad no descifra (copiarlo a otro perfil no sirve)", () => {
  const stored = encrypt("12345678Z", key, "user-1");
  assert.throws(() => decrypt(stored, key, "user-2"));
});

test("la clave tiene que ser de 32 bytes", () => {
  assert.throws(() => encrypt("x", randomBytes(16)), /32 bytes/);
});

test("PII_ENCRYPTION_KEY: vacía, null; mal puesta, error al arrancar", () => {
  assert.equal(piiKeyFrom({}), null);
  assert.equal(piiKeyFrom({ PII_ENCRYPTION_KEY: "  " }), null);
  const good = randomBytes(32).toString("base64");
  assert.deepEqual(piiKeyFrom({ PII_ENCRYPTION_KEY: good }), Buffer.from(good, "base64"));
  assert.equal(piiKeyFrom({ PII_ENCRYPTION_KEY: good.replace(/=$/, "") }).length, 32);
  assert.throws(() => piiKeyFrom({ PII_ENCRYPTION_KEY: randomBytes(16).toString("base64") }), /PII_ENCRYPTION_KEY/);
  assert.throws(() => piiKeyFrom({ PII_ENCRYPTION_KEY: "no-es-base64-!!" }), /PII_ENCRYPTION_KEY/);
});
