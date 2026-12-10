import assert from "node:assert/strict";
import { createServer } from "node:http";
import { after, before, describe, it } from "node:test";
import { createStockClient } from "./stockClient.js";

/*
 * El cliente de la API interna contra un servidor HTTP de verdad (sin la API): cabeceras, errores que
 * se reenvían, cuándo es 503 y el único reintento, solo en error de red.
 */
const TOKEN = "t".repeat(40);
let server;
let url;
let handler;
const seen = [];
before(async () => {
  server = createServer((req, res) => {
    let body = "";
    req.on("data", (chunk) => (body += chunk));
    req.on("end", () => {
      seen.push({ method: req.method, url: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
      handler(req, res);
    });
  });
  await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
  url = `http://127.0.0.1:${server.address().port}`;
});
after(() => new Promise((resolve) => server.close(resolve)));

const reply = (status, body) => (req, res) => {
  res.writeHead(status, { "content-type": "application/json" });
  res.end(JSON.stringify(body));
};
const client = (options = {}) => createStockClient({ url, token: TOKEN, timeoutMs: 300, ...options });
const ORDER = "6758a0c1e4b0a1b2c3d4e5f6";

describe("stockClient", () => {
  it("manda X-Internal-Token y X-Request-Id, y devuelve el data", async () => {
    handler = reply(201, { data: { orderId: ORDER, state: "held" } });
    seen.length = 0;
    const requestId = "3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b";
    const body = { orderId: ORDER, userId: ORDER, expectedTotal: 10, expiresAt: new Date().toISOString() };
    assert.deepEqual(await client().reserve(body, { requestId }), { orderId: ORDER, state: "held" });
    assert.deepEqual([seen[0].method, seen[0].url, seen[0].headers["x-internal-token"], seen[0].headers["x-request-id"]], ["POST", "/internal/reservations", TOKEN, requestId]);
    assert.deepEqual(seen[0].body, body);

    await client().confirm(ORDER, { late: true });
    await client().release(ORDER, { reason: "expired" });
    assert.deepEqual(seen.slice(1).map((request) => [request.url, request.body]), [
      [`/internal/reservations/${ORDER}/confirm`, { late: true }],
      [`/internal/reservations/${ORDER}/release`, { reason: "expired" }],
    ]);
  });

  it("un error de negocio de la API se reenvía tal cual (status, message, code, details)", async () => {
    const apiError = { statusCode: 409, error: "Conflict", message: "The cart total has changed", code: "CART_TOTAL_CHANGED", details: [{ field: "expectedTotal", message: "the cart total is now 120" }] };
    handler = reply(409, apiError);
    await assert.rejects(client().reserve({}), (error) => {
      assert.deepEqual([error.status, error.message, error.code, error.details, error.publicCode, error.fromStock], [409, apiError.message, apiError.code, apiError.details, true, true]);
      return true;
    });
  });

  it("401 (token que no vale), 404 sin code (/internal sin montar) o 5xx: 503 STOCK_UNAVAILABLE", async () => {
    for (const [status, body, lost] of [[401, { message: "Authentication required" }, false], [404, { message: "Endpoint not found" }, false], [500, { message: "boom" }, true]]) {
      handler = reply(status, body);
      await assert.rejects(client().release(ORDER, { reason: "expired" }), (error) => {
        assert.deepEqual([error.status, error.code, error.lost], [503, "STOCK_UNAVAILABLE", lost], String(status));
        return true;
      });
    }
  });

  it("sin INTERNAL_API_TOKEN ni lo intenta", async () => {
    seen.length = 0;
    await assert.rejects(client({ token: null }).reserve({}), { code: "STOCK_UNAVAILABLE" });
    assert.equal(seen.length, 0);
  });

  it("un timeout es 503 (lost: la API quizá lo hizo) y no se reintenta", async () => {
    seen.length = 0;
    handler = (req, res) => setTimeout(reply(200, { data: {} }), 600, req, res);
    await assert.rejects(client().confirm(ORDER), (error) => {
      assert.deepEqual([error.status, error.code, error.lost], [503, "STOCK_UNAVAILABLE", true]);
      return true;
    });
    assert.equal(seen.length, 1);
  });

  it("un error de red se reintenta una vez: si la segunda sale bien, vale", async () => {
    let attempts = 0;
    const flaky = async (...args) => {
      attempts++;
      if (attempts === 1) throw new TypeError("fetch failed");
      return fetch(...args);
    };
    handler = reply(200, { data: { state: "released" } });
    assert.deepEqual(await client({ fetch: flaky }).release(ORDER, { reason: "expired" }), { state: "released" });
    assert.equal(attempts, 2);

    let down = 0;
    const dead = async () => {
      down++;
      throw new TypeError("fetch failed");
    };
    await assert.rejects(client({ fetch: dead }).release(ORDER, { reason: "expired" }), (error) => error.code === "STOCK_UNAVAILABLE" && error.lost === false);
    assert.equal(down, 2);
  });
});
