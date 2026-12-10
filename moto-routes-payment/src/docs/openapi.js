/*
 * La documentación OpenAPI del servicio, en /payments/docs (solo fuera de producción). Escrita a
 * mano, como la de auth. Crece con cada fase: en la 1 solo están la salud y la clave de los QR.
 * Para probar lo que pide sesión: login en /auth/docs, copia el token y pulsa Authorize.
 */
export function buildOpenApi() {
  return {
    openapi: "3.0.3",
    info: {
      title: "Routly Payments",
      version: "1.0.0",
      description:
        "Pedidos, cobros con Stripe, entradas nominales con QR y check-in. La sesión es la de auth " +
        "(token RS256 comprobado con su JWKS). Las plazas las aparta y las suelta la API (por /internal, " +
        "que no pasa por la gateway). Cada respuesta lleva X-Request-Id.",
    },
    servers: [{ url: "/" }],
    components: {
      securitySchemes: { bearer: { type: "http", scheme: "bearer", bearerFormat: "JWT" } },
      schemas: {
        Error: {
          type: "object",
          properties: {
            statusCode: { type: "integer" },
            error: { type: "string" },
            message: { type: "string" },
            code: { type: "string", description: "TOKEN_EXPIRED, TOKEN_INVALID o uno propio del servicio" },
            details: { type: "array", items: { type: "object", properties: { field: { type: "string" }, message: { type: "string" } } } },
          },
        },
        Jwks: {
          type: "object",
          properties: {
            keys: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  kty: { type: "string", example: "OKP" },
                  crv: { type: "string", example: "Ed25519" },
                  x: { type: "string" },
                  kid: { type: "string" },
                  alg: { type: "string", example: "EdDSA" },
                  use: { type: "string", example: "sig" },
                },
              },
            },
          },
        },
      },
    },
    paths: {
      "/payments/health": {
        get: { tags: ["Estado"], summary: "El servicio está vivo", responses: { 200: { description: "{ ok: true }" } } },
      },
      "/payments/ready": {
        get: {
          tags: ["Estado"],
          summary: "Listo para cobrar: MongoDB y la API interna responden",
          responses: {
            200: { description: '{ ok: true, checks: { database: "up", api: "up" } }' },
            503: { description: "Algo no responde: el estado de cada uno en checks" },
          },
        },
      },
      "/payments/.well-known/jwks.json": {
        get: {
          tags: ["Entradas"],
          summary: "La clave pública (Ed25519) para comprobar los QR de las entradas, también sin conexión",
          responses: {
            200: { description: "El JWKS", content: { "application/json": { schema: { $ref: "#/components/schemas/Jwks" } } } },
          },
        },
      },
    },
  };
}
