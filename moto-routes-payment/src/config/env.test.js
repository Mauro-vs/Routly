import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { loadConfig } from "./env.js";

describe("loadConfig", () => {
  it("sin .env, los valores de desarrollo", () => {
    const config = loadConfig({});
    assert.equal(config.env, "development");
    assert.equal(config.port, 3003);
    assert.equal(config.trustProxy, 0);
    assert.equal(config.mongodbUri, "mongodb://localhost:27017/moto_routes?replicaSet=rs0");
    assert.equal(config.session.jwksUrl, "http://localhost:3002/auth/.well-known/jwks.json");
    assert.equal(config.session.issuer, "routly-auth");
    assert.equal(config.session.audience, "routly");
    assert.equal(config.session.cookieName, "routly_session");
    assert.equal(config.api.url, "http://localhost:3000");
    assert.equal(config.api.token, null);
    assert.equal(config.api.timeoutMs, 5_000);
    assert.equal(config.orders.holdMinutes, 15);
    assert.throws(() => loadConfig({ NODE_ENV: "test", ORDER_HOLD_MINUTES: "0" }), /ORDER_HOLD_MINUTES/);
    assert.equal(config.tickets.privateKeyFile, "keys/tickets-private.pem");
    assert.equal(config.swagger, true);
  });

  it("CORS_ORIGIN se parte por comas, sin huecos", () => {
    assert.deepEqual(loadConfig({ CORS_ORIGIN: " http://a.dev, ,https://b.dev " }).corsOrigins, ["http://a.dev", "https://b.dev"]);
  });

  it("las URL pierden la barra final", () => {
    assert.equal(loadConfig({ API_INTERNAL_URL: "http://api:3000/" }).api.url, "http://api:3000");
  });

  it("con Secure, la cookie es __Secure-routly_session (como en auth y la API)", () => {
    assert.equal(loadConfig({ COOKIE_SECURE: "true" }).session.cookieName, "__Secure-routly_session");
  });

  it("la clave de los QR por el entorno, con los \\n escapados", () => {
    const config = loadConfig({ TICKET_PRIVATE_KEY: "-----BEGIN PRIVATE KEY-----\\nabc\\n-----END PRIVATE KEY-----" });
    assert.equal(config.tickets.privateKey, "-----BEGIN PRIVATE KEY-----\nabc\n-----END PRIVATE KEY-----");
  });

  it("un INTERNAL_API_TOKEN corto no vale", () => {
    assert.throws(() => loadConfig({ INTERNAL_API_TOKEN: "corto" }), /INTERNAL_API_TOKEN: must be at least 32 characters/);
    assert.equal(loadConfig({ INTERNAL_API_TOKEN: "x".repeat(32) }).api.token, "x".repeat(32));
  });

  it("DOCUMENT_HASH_PEPPER: sin él, null; corto, no vale", () => {
    assert.equal(loadConfig({}).holders.pepper, null);
    assert.throws(() => loadConfig({ DOCUMENT_HASH_PEPPER: "corto" }), /DOCUMENT_HASH_PEPPER: must be at least 32 characters/);
    assert.equal(loadConfig({ DOCUMENT_HASH_PEPPER: "p".repeat(32) }).holders.pepper, "p".repeat(32));
  });

  it("dice qué no vale, campo a campo", () => {
    assert.throws(() => loadConfig({ PORT: "abc", API_INTERNAL_URL: "ftp://x" }), (error) => {
      assert.match(error.message, /Invalid configuration in \.env/);
      assert.match(error.message, /PORT/);
      assert.match(error.message, /API_INTERNAL_URL/);
      return true;
    });
  });

  it("en producción: AUTH_JWKS_URL, INTERNAL_API_TOKEN y DOCUMENT_HASH_PEPPER obligatorios, sin Swagger y cookie Secure", () => {
    assert.throws(() => loadConfig({ NODE_ENV: "production", INTERNAL_API_TOKEN: "x".repeat(32) }), /AUTH_JWKS_URL: is required/);
    assert.throws(
      () => loadConfig({ NODE_ENV: "production", AUTH_JWKS_URL: "https://auth.routly.dev/auth/.well-known/jwks.json" }),
      /INTERNAL_API_TOKEN: is required/,
    );
    assert.throws(
      () =>
        loadConfig({ NODE_ENV: "production", AUTH_JWKS_URL: "https://auth.routly.dev/auth/.well-known/jwks.json", INTERNAL_API_TOKEN: "x".repeat(32) }),
      /DOCUMENT_HASH_PEPPER: is required/,
    );
    const config = loadConfig({
      NODE_ENV: "production",
      AUTH_JWKS_URL: "https://auth.routly.dev/auth/.well-known/jwks.json",
      INTERNAL_API_TOKEN: "x".repeat(32),
      DOCUMENT_HASH_PEPPER: "p".repeat(32),
    });
    assert.equal(config.swagger, false);
    assert.equal(config.session.cookieName, "__Secure-routly_session");
  });
});
