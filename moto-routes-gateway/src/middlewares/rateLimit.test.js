import assert from "node:assert/strict";
import { describe, it } from "node:test";
import { rawRequest, startStack } from "../testing/helpers.js";
import { isCheckIn, isCheckout, isCostlyAi, sessionOrIpKey } from "./rateLimit.js";

describe("límites de peticiones", () => {
  it("el general corta con 429, Retry-After y el formato común", async () => {
    const stack = await startStack({ env: { RATE_LIMIT_MAX: "3", RATE_LIMIT_WINDOW_MS: "60000", ACCESS_LOG: "true" } });
    try {
      for (let i = 0; i < 3; i++) assert.equal((await stack.gateway.request("/api/shop/experiences")).status, 200);
      const { status, headers, body } = await stack.gateway.request("/auth/.well-known/jwks.json");
      assert.equal(status, 429);
      assert.ok(Number(headers.get("retry-after")) >= 1);
      assert.deepEqual(body, { statusCode: 429, error: "Too Many Requests", message: "Too many requests, please try again later" });
      assert.equal(stack.gateway.logs.at(-1).blockedBy, "rate limit (general)");
      assert.equal(stack.auth.requests.length, 0);
    } finally {
      await stack.close();
    }
  });

  it("los frontales y /gateway no cuentan", async () => {
    const stack = await startStack({ env: { RATE_LIMIT_MAX: "1" } });
    try {
      for (let i = 0; i < 5; i++) {
        assert.equal((await rawRequest(stack.gateway.base, "/main.js", { headers: { host: "routly.localhost" } })).status, 200);
        assert.equal((await stack.gateway.request("/gateway/health")).status, 200);
      }
    } finally {
      await stack.close();
    }
  });

  it("el de la IA, más estricto, solo para el chat y los textos", async () => {
    const stack = await startStack({ env: { AI_RATE_LIMIT_MAX: "2" } });
    try {
      const chat = () => stack.gateway.request("/ai/chat", { method: "POST" });
      assert.equal((await chat()).status, 200);
      assert.equal((await stack.gateway.request("/ai/experiences/costa/insights")).status, 200);
      assert.equal((await chat()).status, 429);
      // El tiempo y las paradas no gastan cuota de la IA
      assert.equal((await stack.gateway.request("/ai/experiences/costa/weather")).status, 200);
    } finally {
      await stack.close();
    }
  });
});

describe("el del check-in", () => {
  it("cuenta /payments/check-ins por usuario: otro guía no se queda sin cupo", async () => {
    const stack = await startStack({ env: { CHECKIN_RATE_LIMIT_MAX: "2", ACCESS_LOG: "true" } });
    try {
      const scan = (sub) =>
        stack.gateway.request("/payments/check-ins", { method: "POST", headers: { authorization: `Bearer x.${Buffer.from(JSON.stringify({ sub })).toString("base64url")}.y` } });
      // Tokens falsos: la puerta dice 401, pero cuentan (el límite va antes)
      assert.equal((await scan("guia-1")).status, 401);
      assert.equal((await scan("guia-1")).status, 401);
      assert.equal((await scan("guia-1")).status, 429);
      assert.equal(stack.gateway.logs.at(-1).blockedBy, "rate limit (check-in)");
      assert.equal((await scan("guia-2")).status, 401);
    } finally {
      await stack.close();
    }
  });
});

describe("el del checkout", () => {
  it("solo cuenta POST /payments/checkout: lo demás de pagos sigue con el general", async () => {
    const stack = await startStack({ env: { CHECKOUT_RATE_LIMIT_MAX: "2", ACCESS_LOG: "true" } });
    try {
      const create = () => stack.gateway.request("/payments/checkout", { method: "POST" });
      // Sin sesión: la puerta responde 401, pero cuenta igual (va antes)
      assert.equal((await create()).status, 401);
      assert.equal((await create()).status, 401);
      const blocked = await create();
      assert.equal(blocked.status, 429);
      assert.equal(stack.gateway.logs.at(-1).blockedBy, "rate limit (checkout)");
      assert.equal((await stack.gateway.request("/payments/orders/mine")).status, 401);
      assert.equal((await stack.gateway.request("/payments/health")).status, 200);
    } finally {
      await stack.close();
    }
  });

  it("isCheckIn y su clave: el sub del token o, sin él, la IP", () => {
    assert.equal(isCheckIn({ path: "/payments/check-ins" }), true);
    assert.equal(isCheckIn({ path: "/payments/check-ins/6710a1b2c3d4e5f6a7b8c9b1" }), true);
    assert.equal(isCheckIn({ path: "/payments/checkout" }), false);
    const token = (payload) => `x.${Buffer.from(JSON.stringify(payload)).toString("base64url")}.y`;
    assert.equal(sessionOrIpKey({ headers: { authorization: `Bearer ${token({ sub: "u1" })}` }, ip: "1.2.3.4" }), "sub:u1");
    assert.equal(sessionOrIpKey({ headers: { cookie: `routly_session=${token({ sub: "u2" })}` }, ip: "1.2.3.4" }), "sub:u2");
    assert.equal(sessionOrIpKey({ headers: {}, ip: "1.2.3.4" }), "ip:1.2.3.4");
    assert.equal(sessionOrIpKey({ headers: { authorization: "Bearer roto" }, ip: "1.2.3.4" }), "ip:1.2.3.4");
  });

  it("isCheckout", () => {
    assert.equal(isCheckout({ method: "POST", path: "/payments/checkout" }), true);
    assert.equal(isCheckout({ method: "POST", path: "/payments/checkout/" }), true);
    assert.equal(isCheckout({ method: "GET", path: "/payments/checkout" }), false);
    assert.equal(isCheckout({ method: "POST", path: "/payments/orders/x1/cancel" }), false);
  });
});

describe("isCostlyAi", () => {
  const costly = (method, path) => isCostlyAi({ method, path });

  it("el chat, los textos y los resúmenes de opiniones gastan cuota de la IA", () => {
    assert.equal(costly("POST", "/ai/chat"), true);
    assert.equal(costly("GET", "/ai/experiences/costa/insights"), true);
    assert.equal(costly("GET", "/ai/experiences/costa/reviews-summary"), true);
    assert.equal(costly("GET", "/ai/hosts/ana-rutas-1/reviews-summary"), true);
  });

  it("el tiempo, las paradas y el mapa, no", () => {
    assert.equal(costly("GET", "/ai/experiences/costa/weather"), false);
    assert.equal(costly("GET", "/ai/experiences/costa/route"), false);
    assert.equal(costly("GET", "/ai/hosts/ana/insights"), false);
  });
});

describe("HSTS", () => {
  it("solo en producción con HTTPS", async () => {
    const dev = await startStack();
    const prod = await startStack({ env: { NODE_ENV: "production" } });
    try {
      assert.equal((await dev.gateway.request("/gateway/health")).headers.get("strict-transport-security"), null);
      assert.equal(
        (await prod.gateway.request("/gateway/health")).headers.get("strict-transport-security"),
        "max-age=15552000; includeSubDomains",
      );
    } finally {
      await dev.close();
      await prod.close();
    }
  });
});
