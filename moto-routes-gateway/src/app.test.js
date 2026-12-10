import assert from "node:assert/strict";
import { after, before, describe, it } from "node:test";
import { startStack } from "./testing/helpers.js";
import { signToken } from "./testing/tokens.js";

describe("reparto por prefijo", () => {
  let stack;
  let session;
  before(async () => {
    session = { cookie: `routly_session=${await signToken()}` };
    stack = await startStack({
      auth: {
        // Como el login de auth: dos cookies con su Path, que tienen que llegar intactas
        "POST /auth/login": (req, res) => {
          res.setHeader("set-cookie", [
            "routly_session=abc.def.ghi; Path=/; HttpOnly; SameSite=Strict",
            "routly_refresh=opaco; Path=/auth; HttpOnly; SameSite=Strict",
          ]);
          res.setHeader("content-type", "application/json");
          res.end(JSON.stringify({ ok: true }));
        },
      },
      api: {
        // Como la API cuando repite la respuesta guardada de una Idempotency-Key
        "POST /api/cart/items": (req, res) => {
          res.setHeader("idempotent-replayed", "true");
          res.setHeader("content-type", "application/json");
          res.statusCode = 201;
          res.end(JSON.stringify({ key: req.headers["idempotency-key"] }));
        },
      },
    });
  });
  after(() => stack.close());

  for (const [path, service] of [
    ["/api/shop/experiences", "api"],
    ["/api", "api"],
    ["/auth/me", "auth"],
    ["/auth/.well-known/jwks.json", "auth"],
    ["/ai/experiences/costa/weather", "ai"],
    ["/payments/orders/mine", "payment"],
    ["/payments/.well-known/jwks.json", "payment"],
    ["/health", "api"],
  ]) {
    it(`${path} va a ${service}, con la misma ruta`, async () => {
      const { status, body } = await stack.gateway.request(path, { headers: session });
      assert.equal(status, 200);
      assert.equal(body.url, path);
      assert.equal(stack[service].requests.at(-1).url, path);
    });
  }

  it("la query llega intacta", async () => {
    const { body } = await stack.gateway.request("/api/shop/experiences?q=costa%20brava&page=2&sort=-price");
    assert.equal(body.url, "/api/shop/experiences?q=costa%20brava&page=2&sort=-price");
  });

  it("un prefijo parecido no cuenta: /apix no es /api", async () => {
    const before = stack.api.requests.length;
    const { status, body } = await stack.gateway.request("/apix/users");
    // Sin prefijo de servicio, toca a un frontal, y 127.0.0.1 no es ninguno
    assert.equal(status, 421);
    assert.equal(body.message, "Unknown host: use routly.localhost or panel.routly.localhost");
    assert.equal(stack.api.requests.length, before);
  });

  it("reenvía el método, el cuerpo, Cookie y Authorization sin tocarlos", async () => {
    const token = await signToken();
    const { body } = await stack.gateway.request("/api/routes/1", {
      method: "PATCH",
      headers: { "content-type": "application/json", cookie: `routly_session=${token}; tema=oscuro`, authorization: `Bearer ${token}` },
      body: JSON.stringify({ name: "Costa" }),
    });
    assert.equal(body.method, "PATCH");
    assert.equal(body.body, '{"name":"Costa"}');
    assert.equal(body.headers.cookie, `routly_session=${token}; tema=oscuro`);
    assert.equal(body.headers.authorization, `Bearer ${token}`);
  });

  it("la Idempotency-Key llega a la API y su Idempotent-Replayed vuelve al cliente", async () => {
    const key = "3f1c9a52-7b4e-4d2a-9c61-0e8f5b2d7a14";
    const { status, headers, body } = await stack.gateway.request("/api/cart/items", {
      method: "POST",
      headers: { ...session, "content-type": "application/json", "idempotency-key": key },
      body: JSON.stringify({ departureId: "6710a1b2c3d4e5f6a7b8c901" }),
    });
    assert.equal(status, 201);
    assert.equal(body.key, key);
    assert.equal(stack.api.requests.at(-1).headers["idempotency-key"], key);
    assert.equal(headers.get("idempotent-replayed"), "true");
  });

  it("el webhook de Stripe pasa sin sesión, con el body byte a byte y su Stripe-Signature", async () => {
    // Espacios, saltos de línea y acentos: si algo lo reformateara, la firma de Stripe no cuadraría
    const body = '{\n  "id": "evt_1",  "type": "payment_intent.succeeded", "nota": "pedido de María"\n}';
    const signature = "t=1733760000,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd";
    const { status } = await stack.gateway.request("/api/payments/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body,
    });
    assert.equal(status, 200);
    const received = stack.api.requests.at(-1);
    assert.equal(received.url, "/api/payments/webhook");
    assert.equal(received.body, body);
    assert.equal(received.headers["stripe-signature"], signature);
  });

  it("el webhook de Stripe del servicio de pagos también: sin sesión, byte a byte y con su firma", async () => {
    const body = '{\n  "id": "evt_2",  "type": "payment_intent.succeeded", "nota": "pedido de María"\n}';
    const signature = "t=1733760000,v1=5257a869e7ecebeda32affa62cdca3fa51cad7e77a0e56ff536d0ce8e108d8bd";
    const { status } = await stack.gateway.request("/payments/webhook", {
      method: "POST",
      headers: { "content-type": "application/json", "stripe-signature": signature },
      body,
    });
    assert.equal(status, 200);
    const received = stack.payment.requests.at(-1);
    assert.equal(received.url, "/payments/webhook");
    assert.equal(received.body, body);
    assert.equal(received.headers["stripe-signature"], signature);
  });

  it("lo demás de /payments pide sesión en la puerta: sin ella no llega al servicio", async () => {
    const before = stack.payment.requests.length;
    const { status, body } = await stack.gateway.request("/payments/orders/mine");
    assert.equal(status, 401);
    assert.equal(body.message, "Authentication required");
    assert.equal(stack.payment.requests.length, before);
    // Su salud y la clave de los QR, sí
    for (const path of ["/payments/health", "/payments/ready", "/payments/.well-known/jwks.json"]) {
      assert.equal((await stack.gateway.request(path)).status, 200, path);
    }
  });

  it("/internal no existe desde fuera: 404 y no llega a nadie, ni con sesión ni disfrazado", async () => {
    const counts = () => ["api", "auth", "ai", "payment", "web", "panel"].map((name) => stack[name].requests.length);
    const before = counts();
    for (const [method, path] of [
      ["POST", "/internal/reservations"],
      ["POST", "/internal/reservations/6710a1b2c3d4e5f6a7b8c9b1/confirm"],
      ["GET", "/internal/users/6710a1b2c3d4e5f6a7b8c9b1/holder"],
      ["GET", "/internal"],
      ["POST", "/INTERNAL/reservations"],
      ["POST", "/%69nternal/reservations"],
    ]) {
      const { status, body } = await stack.gateway.request(path, {
        method,
        headers: { ...session, "x-internal-token": "x".repeat(40), "content-type": "application/json" },
        ...(method === "POST" && { body: "{}" }),
      });
      assert.equal(status, 404, `${method} ${path}`);
      assert.equal(body.statusCode, 404);
    }
    assert.deepEqual(counts(), before);
    // Lo que solo se parece sí sigue su camino (al frontal, que para 127.0.0.1 no hay)
    assert.equal((await stack.gateway.request("/internals")).status, 421);
  });

  it("el Set-Cookie de auth llega tal cual: mismo Path y sin Domain", async () => {
    const { headers } = await stack.gateway.request("/auth/login", { method: "POST" });
    assert.deepEqual(headers.getSetCookie(), [
      "routly_session=abc.def.ghi; Path=/; HttpOnly; SameSite=Strict",
      "routly_refresh=opaco; Path=/auth; HttpOnly; SameSite=Strict",
    ]);
  });

  it("conserva el Host y añade sus X-Forwarded-*", async () => {
    const { body } = await stack.gateway.request("/api/routes");
    const host = new URL(stack.gateway.base).host;
    assert.equal(body.headers.host, host);
    assert.equal(body.headers["x-forwarded-host"], host);
    assert.equal(body.headers["x-forwarded-proto"], "http");
    assert.equal(body.headers["x-forwarded-for"], "127.0.0.1");
  });

  it("borra los X-Forwarded-* y la IP que se inventa el cliente", async () => {
    const { body } = await stack.gateway.request("/api/routes", {
      headers: {
        "x-forwarded-for": "6.6.6.6",
        "x-forwarded-proto": "https",
        "x-forwarded-host": "evil.example",
        forwarded: "for=6.6.6.6",
        "x-real-ip": "6.6.6.6",
      },
    });
    assert.equal(body.headers["x-forwarded-for"], "127.0.0.1");
    assert.equal(body.headers["x-forwarded-proto"], "http");
    assert.notEqual(body.headers["x-forwarded-host"], "evil.example");
    assert.equal(body.headers.forwarded, undefined);
    assert.equal(body.headers["x-real-ip"], undefined);
  });

  it("nadie puede colar cabeceras de identidad", async () => {
    const { body } = await stack.gateway.request("/api/users", {
      headers: { ...session, "x-user-id": "1", "x-user-role": "admin", "x-auth-user": "admin", "x-authenticated-user": "admin" },
    });
    for (const name of ["x-user-id", "x-user-role", "x-auth-user", "x-authenticated-user"]) {
      assert.equal(body.headers[name], undefined, name);
    }
  });

  it("no dice que es Express", async () => {
    const { headers } = await stack.gateway.request("/gateway/health");
    assert.equal(headers.get("x-powered-by"), null);
  });

  it("un cuerpo más grande que MAX_BODY_BYTES es un 413 y no llega al servicio", async () => {
    const small = await startStack({ env: { MAX_BODY_BYTES: "1024" } });
    try {
      const { status, body } = await small.gateway.request("/api/images", { method: "POST", body: "x".repeat(2048) });
      assert.equal(status, 413);
      assert.equal(body.message, "Request body is larger than 1024 bytes");
      assert.equal(small.api.requests.length, 0);
    } finally {
      await small.close();
    }
  });
});
