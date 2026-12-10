import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import express from "express";
import { createLocalJWKSet } from "jose";
import { createMemorySessions, otherSessionKey, SESSION_JWKS, signSessionToken } from "../testing/helpers.js";
import { errorHandler } from "./errorHandler.js";
import { allowRoles, createAuthenticate } from "./authenticate.js";

const SESSION = { issuer: "routly-auth", audience: "routly", cookieName: "routly_session" };

/**
 * Una app mínima con authenticate (y allowRoles en /buyers), para probar la sesión sin depender de
 * las rutas de las fases siguientes.
 */
async function startProtected({ keySet = createLocalJWKSet(SESSION_JWKS) } = {}) {
  const memory = createMemorySessions();
  const authenticate = createAuthenticate({ keySet, session: SESSION, sessions: memory.sessions, corsOrigins: ["https://routly.dev"] });
  const app = express();
  app.get("/me", authenticate, (req, res) => res.json(req.user));
  app.post("/me", authenticate, (req, res) => res.json(req.user));
  app.post("/buyers", authenticate, allowRoles("rider", "host"), (req, res) => res.json({ ok: true }));
  app.use(errorHandler);
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    memory,
    async request(path, init = {}) {
      const response = await fetch(`${base}${path}`, init);
      return { status: response.status, headers: response.headers, body: await response.json() };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}

const bearer = (token) => ({ authorization: `Bearer ${token}` });

describe("authenticate", () => {
  let app;
  before(async () => {
    app = await startProtected();
  });
  after(() => app.close());

  it("con un token bueno deja el usuario de la base de datos en req.user (el rol de la BBDD, no el del token)", async () => {
    const id = app.memory.seed.user({ role: "host", name: "Lucía", email: "lucia@routly.dev" });
    const token = await signSessionToken(id, { role: "admin" });
    const { status, body } = await app.request("/me", { headers: bearer(token) });
    assert.equal(status, 200);
    assert.deepEqual(body, { id, email: "lucia@routly.dev", name: "Lucía", role: "host" });
  });

  it("también con la cookie de sesión", async () => {
    const id = app.memory.seed.user();
    const token = await signSessionToken(id);
    const { status } = await app.request("/me", { headers: { cookie: `tema=oscuro; routly_session=${token}` } });
    assert.equal(status, 200);
  });

  it("sin token: 401 sin code", async () => {
    const { status, body, headers } = await app.request("/me");
    assert.equal(status, 401);
    assert.equal(body.code, undefined);
    assert.equal(headers.get("www-authenticate"), "Bearer");
  });

  it("caducado: 401 TOKEN_EXPIRED", async () => {
    const id = app.memory.seed.user();
    const token = await signSessionToken(id, { expiresIn: -120 });
    const { status, body, headers } = await app.request("/me", { headers: bearer(token) });
    assert.equal(status, 401);
    assert.equal(body.code, "TOKEN_EXPIRED");
    assert.equal(headers.get("www-authenticate"), 'Bearer error="invalid_token"');
  });

  for (const [name, options] of [
    ["firmado con otra clave", { key: otherSessionKey }],
    ["de otro emisor", { issuer: "otro" }],
    ["para otra audiencia", { audience: "otra" }],
    ["con un jti que no es un UUID", { jti: "abc" }],
  ]) {
    it(`${name}: 401 TOKEN_INVALID`, async () => {
      const id = app.memory.seed.user();
      const { status, body } = await app.request("/me", { headers: bearer(await signSessionToken(id, options)) });
      assert.equal(status, 401);
      assert.equal(body.code, "TOKEN_INVALID");
    });
  }

  it("Authorization mal formada: 401 TOKEN_INVALID", async () => {
    for (const header of ["Basic abc", "Bearer", "Bearer a.b.c d.e.f"]) {
      const { status, body } = await app.request("/me", { headers: { authorization: header } });
      assert.equal(status, 401, header);
      assert.equal(body.code, "TOKEN_INVALID", header);
    }
  });

  it("cerrado con logout (lista negra): 401", async () => {
    const id = app.memory.seed.user();
    const jti = randomUUID();
    const token = await signSessionToken(id, { jti });
    assert.equal((await app.request("/me", { headers: bearer(token) })).status, 200);
    app.memory.seed.revoke(jti);
    const { status, body } = await app.request("/me", { headers: bearer(token) });
    assert.equal(status, 401);
    assert.equal(body.code, "TOKEN_INVALID");
  });

  for (const [name, user, update] of [
    ["usuario desactivado", {}, { isActive: false }],
    ["rol desactivado", {}, { role: { name: "rider", isActive: false } }],
    ["contraseña cambiada (otro tokenVersion)", {}, { tokenVersion: 1 }],
  ]) {
    it(`${name}: el token deja de valer al momento`, async () => {
      const id = app.memory.seed.user(user);
      const token = await signSessionToken(id);
      assert.equal((await app.request("/me", { headers: bearer(token) })).status, 200);
      app.memory.seed.update(id, update);
      assert.equal((await app.request("/me", { headers: bearer(token) })).status, 401);
    });
  }

  it("un usuario que no existe: 401", async () => {
    const token = await signSessionToken("bbbbbbbbbbbbbbbbbbbbbbbb");
    assert.equal((await app.request("/me", { headers: bearer(token) })).status, 401);
  });

  describe("CSRF con la cookie", () => {
    it("un POST desde otro origen: 403", async () => {
      const id = app.memory.seed.user();
      const token = await signSessionToken(id);
      const { status, body } = await app.request("/me", {
        method: "POST",
        headers: { cookie: `routly_session=${token}`, origin: "https://malo.dev" },
      });
      assert.equal(status, 403);
      assert.equal(body.message, "Request origin not allowed");
    });

    it("desde uno de CORS_ORIGIN, desde localhost (fuera de producción) o sin Origin: pasa", async () => {
      const id = app.memory.seed.user();
      const token = await signSessionToken(id);
      for (const origin of ["https://routly.dev", "http://localhost:4300", undefined]) {
        const headers = { cookie: `routly_session=${token}`, ...(origin && { origin }) };
        assert.equal((await app.request("/me", { method: "POST", headers })).status, 200, origin);
      }
    });

    it("con Authorization no se mira el origen (no la manda el navegador solo)", async () => {
      const id = app.memory.seed.user();
      const token = await signSessionToken(id);
      const { status } = await app.request("/me", { method: "POST", headers: { ...bearer(token), origin: "https://malo.dev" } });
      assert.equal(status, 200);
    });
  });

  describe("allowRoles", () => {
    it("rider y host compran; admin, 403", async () => {
      for (const [role, expected] of [
        ["rider", 200],
        ["host", 200],
        ["admin", 403],
      ]) {
        const id = app.memory.seed.user({ role });
        const { status } = await app.request("/buyers", { method: "POST", headers: bearer(await signSessionToken(id)) });
        assert.equal(status, expected, role);
      }
    });
  });
});

describe("authenticate con el JWKS de auth caído", () => {
  it("503: el token puede ser bueno, el cliente no debe cerrar la sesión", async () => {
    const keySet = async () => {
      throw new Error("connect ECONNREFUSED 127.0.0.1:3002");
    };
    const app = await startProtected({ keySet });
    const errors = console.error;
    console.error = () => {};
    try {
      const id = app.memory.seed.user();
      const { status, body } = await app.request("/me", { headers: bearer(await signSessionToken(id)) });
      assert.equal(status, 503);
      assert.equal(body.message, "Authentication service unavailable");
    } finally {
      console.error = errors;
      await app.close();
    }
  });
});
