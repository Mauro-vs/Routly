import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { createLocalJWKSet } from "jose";
import { signSessionToken, startApp } from "./testing/helpers.js";

describe("el servicio de pagos", () => {
  let app;
  before(async () => {
    app = await startApp();
  });
  after(() => app.close());

  it("/health y /payments/health responden sin sesión", async () => {
    for (const path of ["/health", "/payments/health"]) {
      const { status, body } = await app.request(path);
      assert.equal(status, 200, path);
      assert.deepEqual(body, { ok: true });
    }
  });

  it("/payments/ready: MongoDB y la API interna responden", async () => {
    const { status, body, headers } = await app.request("/payments/ready");
    assert.equal(status, 200);
    assert.deepEqual(body, { ok: true, checks: { database: "up", api: "up" } });
    assert.equal(headers.get("cache-control"), "no-store");
  });

  it("el JWKS de los QR es público, se puede cachear y solo trae la parte pública", async () => {
    const { status, body, headers } = await app.request("/payments/.well-known/jwks.json");
    assert.equal(status, 200);
    assert.equal(headers.get("cache-control"), "public, max-age=300");
    assert.deepEqual(body, app.ticketKeys.jwks);
    assert.equal(body.keys[0].d, undefined);
  });

  it("Swagger en /payments/docs (fuera de producción)", async () => {
    const { status, body } = await app.request("/payments/docs.json");
    assert.equal(status, 200);
    assert.equal(body.info.title, "Routly Payments");
    assert.ok(body.paths["/payments/ready"]);
    assert.equal((await app.request("/payments/docs/")).status, 200);
  });

  describe("X-Request-Id", () => {
    it("respeta el de la gateway (un UUID)", async () => {
      const id = "3F1C9A52-7B4E-4D2A-9C61-0E8F5B2D7A14";
      const { headers } = await app.request("/payments/health", { headers: { "x-request-id": id } });
      assert.equal(headers.get("x-request-id"), id.toLowerCase());
    });

    it("crea uno si no llega o no es un UUID (no se registra texto libre)", async () => {
      const { headers } = await app.request("/payments/health", { headers: { "x-request-id": "<script>" } });
      assert.match(headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
      const other = await app.request("/payments/health");
      assert.notEqual(other.headers.get("x-request-id"), headers.get("x-request-id"));
    });

    it("también en los errores", async () => {
      const { status, headers } = await app.request("/nada");
      assert.equal(status, 404);
      assert.match(headers.get("x-request-id"), /^[0-9a-f-]{36}$/);
    });
  });

  describe("errores con el formato de siempre", () => {
    it("404 fuera de /payments", async () => {
      const { status, body } = await app.request("/api/orders");
      assert.equal(status, 404);
      assert.deepEqual(body, { statusCode: 404, error: "Not Found", message: "Endpoint GET /api/orders not found" });
    });

    it("lo demás de /payments pide sesión, como la gateway: 401 sin ella, 404 con ella", async () => {
      const anonymous = await app.request("/payments/nada-de-esto");
      assert.equal(anonymous.status, 401);
      assert.equal(anonymous.headers.get("www-authenticate"), "Bearer");
      assert.equal(anonymous.body.message, "Authentication required");

      const userId = app.memory.seed.user();
      const token = await signSessionToken(userId);
      const withSession = await app.request("/payments/nada-de-esto", { headers: { authorization: `Bearer ${token}` } });
      assert.equal(withSession.status, 404);
      assert.equal(withSession.headers.get("cache-control"), "no-store");
    });

    it("un JSON roto es un 400 legible", async () => {
      const userId = app.memory.seed.user();
      const token = await signSessionToken(userId);
      const { status, body } = await app.request("/payments/checkout", {
        method: "POST",
        headers: { authorization: `Bearer ${token}`, "content-type": "application/json" },
        body: "{roto",
      });
      assert.equal(status, 400);
      assert.equal(body.message, "Malformed JSON in request body");
    });

    it("un body desmedido es un 413", async () => {
      const { status } = await app.request("/payments/checkout", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ x: "a".repeat(30_000) }),
      });
      assert.equal(status, 413);
    });
  });

  it("cabeceras de seguridad y sin X-Powered-By", async () => {
    const { headers } = await app.request("/payments/health");
    assert.equal(headers.get("x-powered-by"), null);
    assert.equal(headers.get("x-frame-options"), "DENY");
    assert.equal(headers.get("x-content-type-options"), "nosniff");
  });
});

describe("/payments/ready cuando algo no responde", () => {
  for (const [name, options, checks] of [
    ["MongoDB caído", { databaseUp: false }, { database: "down", api: "up" }],
    ["la API caída", { apiUp: false }, { database: "up", api: "down" }],
  ]) {
    it(`${name}: 503 con el estado de cada uno`, async () => {
      const app = await startApp(options);
      try {
        const { status, body } = await app.request("/payments/ready");
        assert.equal(status, 503);
        assert.deepEqual(body, { ok: false, checks });
        // health no depende de nadie
        assert.equal((await app.request("/payments/health")).status, 200);
      } finally {
        await app.close();
      }
    });
  }
});

describe("en producción", () => {
  it("sin Swagger: /payments/docs es una ruta más (pide sesión)", async () => {
    const app = await startApp({
      env: { NODE_ENV: "production", AUTH_JWKS_URL: "https://auth.routly.dev/auth/.well-known/jwks.json", INTERNAL_API_TOKEN: "x".repeat(32) },
      sessionKeySet: createLocalJWKSet({ keys: [] }),
    });
    try {
      assert.equal((await app.request("/payments/docs.json")).status, 401);
      assert.equal((await app.request("/payments/docs/")).status, 401);
    } finally {
      await app.close();
    }
  });
});
