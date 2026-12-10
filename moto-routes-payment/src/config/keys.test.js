import assert from "node:assert/strict";
import { generateKeyPairSync } from "node:crypto";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { after, describe, it } from "node:test";
import { compactVerify, createLocalJWKSet, CompactSign } from "jose";
import { ticketPem } from "../testing/helpers.js";
import { loadTicketKeys, TICKET_ALGORITHM } from "./keys.js";

const dir = mkdtempSync(path.join(tmpdir(), "routly-payment-keys-"));
after(() => rmSync(dir, { recursive: true, force: true }));

const config = (overrides) => ({ privateKey: null, privateKeyFile: "keys/tickets-private.pem", previousPublicKeyFile: null, ...overrides });

describe("loadTicketKeys", () => {
  it("con la clave Ed25519: el JWKS solo trae la parte pública, con su kid", async () => {
    const keys = await loadTicketKeys(config({ privateKey: ticketPem().privateKey }));
    assert.equal(keys.jwks.keys.length, 1);
    const [jwk] = keys.jwks.keys;
    assert.deepEqual(Object.keys(jwk).sort(), ["alg", "crv", "kid", "kty", "use", "x"]);
    assert.equal(jwk.kty, "OKP");
    assert.equal(jwk.crv, "Ed25519");
    assert.equal(jwk.alg, "EdDSA");
    assert.equal(jwk.kid, keys.kid);
    assert.equal(jwk.d, undefined);
  });

  it("lo que firma la privada se comprueba con el JWKS (sin conexión)", async () => {
    const keys = await loadTicketKeys(config({ privateKey: ticketPem().privateKey }));
    const token = await new CompactSign(new TextEncoder().encode("hola"))
      .setProtectedHeader({ alg: TICKET_ALGORITHM, kid: keys.kid })
      .sign(keys.privateKey);
    const { payload } = await compactVerify(token, createLocalJWKSet(keys.jwks));
    assert.equal(new TextDecoder().decode(payload), "hola");
  });

  it("el kid es estable: la misma clave, el mismo kid", async () => {
    const pem = ticketPem().privateKey;
    assert.equal((await loadTicketKeys(config({ privateKey: pem }))).kid, (await loadTicketKeys(config({ privateKey: pem }))).kid);
  });

  it("sin clave, dice cómo crearla", async () => {
    await assert.rejects(loadTicketKeys(config({ privateKeyFile: path.join(dir, "no-existe.pem") })), /npm run keys/);
  });

  it("una clave que no es Ed25519 (RSA) o que no es un PEM no vale", async () => {
    const rsa = generateKeyPairSync("rsa", { modulusLength: 2048, privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
    await assert.rejects(loadTicketKeys(config({ privateKey: rsa.privateKey })), /must be an Ed25519 key/);
    await assert.rejects(loadTicketKeys(config({ privateKey: "no es un pem" })), /not a valid PEM/);
  });

  it("al rotar, la pública anterior sigue en el JWKS", async () => {
    const previous = ticketPem();
    const file = path.join(dir, "previous.pem");
    writeFileSync(file, previous.publicKey);
    const keys = await loadTicketKeys(config({ privateKey: ticketPem().privateKey, previousPublicKeyFile: file }));
    assert.equal(keys.jwks.keys.length, 2);
    assert.notEqual(keys.jwks.keys[0].kid, keys.jwks.keys[1].kid);
  });
});
