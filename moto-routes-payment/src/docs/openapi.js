/*
 * La documentación OpenAPI del servicio, en /payments/docs (solo fuera de producción). Escrita a
 * mano, como la de auth. Crece con cada fase: en la 3, el checkout y los pedidos.
 * Para probar lo que pide sesión: login en /auth/docs, copia el token y pulsa Authorize.
 */
const error = (description) => ({ description, content: { "application/json": { schema: { $ref: "#/components/schemas/Error" } } } });
const order = (description) => ({ description, content: { "application/json": { schema: { type: "object", properties: { data: { $ref: "#/components/schemas/Order" } } } } } });
const idParam = { name: "id", in: "path", required: true, schema: { type: "string", pattern: "^[0-9a-f]{24}$" } };
// Los filtros de las ventas: días de Madrid (AAAA-MM-DD); to incluye ese día
const day = { type: "string", pattern: "^\\d{4}-\\d{2}-\\d{2}$" };
const salesFilters = [
  { name: "state", in: "query", schema: { type: "string", enum: ["pending", "paid", "expired", "cancelled", "refunded"] } },
  { name: "q", in: "query", description: "Código del pedido, o nombre o correo del comprador", schema: { type: "string", maxLength: 100 } },
  { name: "from", in: "query", schema: day },
  { name: "to", in: "query", schema: day },
];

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
        HolderInput: {
          type: "object",
          description: "{ useProfile: true } (Soy yo) o un titular escrito a mano. documentType y documentNumber van juntos",
          properties: {
            useProfile: { type: "boolean", enum: [true] },
            fullName: { type: "string", example: "Ana López García" },
            email: { type: "string", format: "email" },
            documentType: { type: "string", enum: ["dni", "nie", "passport"] },
            documentNumber: { type: "string", example: "12345678Z" },
          },
        },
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
        Order: {
          type: "object",
          description: "Un pedido con sus líneas, su pago y (en el detalle) sus entradas. Importes en céntimos; total en euros",
          properties: {
            _id: { type: "string" },
            code: { type: "string", example: "RTL-ORD-261210-7K2QX" },
            state: { type: "string", enum: ["pending", "paid", "expired", "cancelled", "refunded"] },
            stockState: { type: "string", enum: ["held", "confirmed", "released", "release_pending"] },
            buyer: { type: "object", properties: { name: { type: "string" }, email: { type: "string" } } },
            totalCents: { type: "integer", example: 22350 },
            total: { type: "number", example: 223.5 },
            totalItems: { type: "integer", example: 3 },
            currency: { type: "string", example: "EUR" },
            expiresAt: { type: "string", format: "date-time" },
            items: { type: "array", items: { type: "object" } },
            payment: { type: "object", nullable: true, properties: { state: { type: "string" }, amountCents: { type: "integer" } } },
            tickets: { type: "array", items: { type: "object" } },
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
      "/payments/checkout": {
        post: {
          tags: ["Pedidos"],
          summary: "Crea el pedido desde el carrito (rider y host). Aparta las plazas 15 min",
          description:
            "Idempotency-Key (UUID v4) obligatoria: la misma clave devuelve el mismo pedido (Idempotent-Replayed: true), " +
            "también si la primera vez la API no respondió (503 STOCK_UNAVAILABLE: reintenta con la misma clave). Los 409 " +
            "de la API llegan tal cual: CART_EMPTY, CART_NOT_READY, CART_TOTAL_CHANGED, BOOKING_ALREADY_EXISTS, NOT_ENOUGH_SEATS " +
            "(y 403 OWN_EXPERIENCE). 422 IDEMPOTENCY_KEY_REUSED con otro body. holders: un titular por plaza de cada salida, " +
            "{ useProfile: true } (Soy yo, el perfil de la API) o { fullName, email, documentType?, documentNumber? }. El número " +
            "se valida (letra del DNI y del NIE), se guardan sus 4 últimos y su HMAC y se descarta. Sin holders (hasta que la web " +
            "los mande), el comprador va en la primera plaza de cada salida.",
          security: [{ bearer: [] }],
          parameters: [{ name: "Idempotency-Key", in: "header", required: true, schema: { type: "string", format: "uuid" } }],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["expectedTotal", "holders"],
                  properties: {
                    expectedTotal: { type: "number", example: 223.5 },
                    holders: {
                      type: "array",
                      items: {
                        type: "object",
                        required: ["departureId", "tickets"],
                        properties: { departureId: { type: "string" }, tickets: { type: "array", items: { $ref: "#/components/schemas/HolderInput" } } },
                      },
                    },
                  },
                },
              },
            },
          },
          responses: {
            201: order("El pedido pending, con líneas, pago y entradas"),
            400: error("Sin Idempotency-Key o body no válido; INVALID_DOCUMENT, HOLDERS_MISMATCH, HOLDER_DOCUMENT_REQUIRED"),
            401: error("Sin sesión"),
            403: error("El admin no compra, o OWN_EXPERIENCE"),
            409: error("Lo que diga la API (el carrito, las plazas...); PROFILE_INCOMPLETE; DUPLICATE_HOLDER"),
            422: error("IDEMPOTENCY_KEY_REUSED"),
            503: error("STOCK_UNAVAILABLE: la API no responde; PII_UNAVAILABLE: falta DOCUMENT_HASH_PEPPER"),
          },
        },
      },
      "/payments/orders/mine": {
        get: {
          tags: ["Pedidos"],
          summary: "Mis compras, paginado (X-Total-Count, X-Page, X-Limit)",
          security: [{ bearer: [] }],
          parameters: [
            { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 50, default: 10 } },
          ],
          responses: { 200: { description: "{ data: [Order] } (sin entradas)" }, 401: error("Sin sesión") },
        },
      },
      "/payments/orders/{id}": {
        get: {
          tags: ["Pedidos"],
          summary: "Un pedido con todo: su dueño o el admin",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: { 200: order("El pedido"), 404: error("ORDER_NOT_FOUND (también si es de otro)") },
        },
      },
      "/payments/orders/{id}/cancel": {
        patch: {
          tags: ["Pedidos"],
          summary: "Cancela un pedido sin pagar: sus plazas vuelven a la salida",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: { 200: order("El pedido cancelled"), 404: error("ORDER_NOT_FOUND"), 409: error("ORDER_NOT_PENDING") },
        },
      },
      "/payments/orders/{id}/intent": {
        post: {
          tags: ["Pagos"],
          summary: "Crea o reutiliza el PaymentIntent del pedido (clave order-<id>-intent): uno por pedido",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: {
            200: { description: "{ data: { clientSecret, amountCents, currency, expiresAt } }" },
            404: error("ORDER_NOT_FOUND"),
            409: error("ORDER_NOT_PENDING, ORDER_EXPIRED, PAYMENT_CANCELLED o PAYMENT_MISMATCH"),
            502: error("PAYMENT_PROVIDER_ERROR: Stripe falló, se puede reintentar"),
            503: error("PAYMENTS_UNAVAILABLE: sin STRIPE_SECRET_KEY"),
          },
        },
      },
      "/payments/orders/{id}/confirm": {
        post: {
          tags: ["Pagos"],
          summary: "Pregunta a Stripe por el pago y, si está cobrado, da el pedido por pagado (markPaid). Idempotente",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: {
            200: order("El pedido paid, con sus entradas valid"),
            202: order("Stripe aún lo procesa: pago processing"),
            402: error("PAYMENT_FAILED: tarjeta rechazada (se puede probar otra mientras el pedido siga pending)"),
            409: error("PAYMENT_NOT_STARTED, PAYMENT_NOT_COMPLETED, PAYMENT_CANCELLED, PAYMENT_MISMATCH o PAYMENT_REFUNDED (pagó tarde sin plazas)"),
            503: error("STOCK_UNAVAILABLE: la API no respondió; no se ha guardado nada, se puede reintentar"),
          },
        },
      },
      "/payments/webhook": {
        post: {
          tags: ["Pagos"],
          summary: "Los avisos de Stripe (firmados con STRIPE_WEBHOOK_SECRET): succeeded, processing y payment_failed. Una vez por evento",
          parameters: [{ name: "Stripe-Signature", in: "header", required: true, schema: { type: "string" } }],
          responses: {
            200: { description: "{ received: true }" },
            400: error("WEBHOOK_SIGNATURE_INVALID"),
            503: error("WEBHOOK_UNAVAILABLE o la API caída: Stripe lo repite"),
          },
        },
      },
      "/payments/admin/orders": {
        get: {
          tags: ["Admin"],
          summary: "Las ventas: todos los pedidos, del más reciente al más antiguo (X-Total-Count, X-Page, X-Limit)",
          security: [{ bearer: [] }],
          parameters: [...salesFilters, { name: "page", in: "query", schema: { type: "integer", minimum: 1, default: 1 } }, { name: "limit", in: "query", schema: { type: "integer", minimum: 1, maximum: 100, default: 20 } }],
          responses: { 200: { description: "{ data: [Order] } (con líneas y pago, sin entradas)" }, 400: error("Filtro que no vale"), 403: error("No es admin") },
        },
      },
      "/payments/admin/orders.csv": {
        get: {
          tags: ["Admin"],
          summary: "Las ventas en CSV (; y coma decimal, UTF-8 con BOM), con los filtros del listado y hasta 5000 filas (X-Truncated)",
          security: [{ bearer: [] }],
          parameters: salesFilters,
          responses: { 200: { description: "text/csv: ventas-AAAA-MM-DD.csv", content: { "text/csv": { schema: { type: "string" } } } }, 403: error("No es admin") },
        },
      },
      "/payments/admin/orders/stats": {
        get: {
          tags: ["Admin"],
          summary: "Las cifras de lo cobrado en el rango (por paidAt): pedidos, entradas, bruto, reembolsado, neto, medio, por día y por estado",
          security: [{ bearer: [] }],
          parameters: salesFilters.filter((param) => param.name === "from" || param.name === "to"),
          responses: {
            200: { description: "{ data: { orders, tickets, grossCents, refundedCents, netCents, averageCents, refundedOrders, byState, byDay: [{ date, orders, grossCents, refundedCents, netCents }] } }" },
            403: error("No es admin"),
          },
        },
      },
      "/payments/admin/orders/{id}": {
        get: {
          tags: ["Admin"],
          summary: "Una venta con todo: entradas con su check-in y la línea de tiempo (created, payment_failed, paid, expired, cancelled, refund, check_in, no_show)",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: { 200: order("El pedido con tickets y timeline"), 403: error("No es admin"), 404: error("ORDER_NOT_FOUND") },
        },
      },
      "/payments/admin/orders/{id}/refund": {
        post: {
          tags: ["Admin"],
          summary: "Reembolsa un pedido pagado, entero o unas entradas, y suelta sus plazas en la API",
          security: [{ bearer: [] }],
          parameters: [idParam],
          requestBody: {
            required: true,
            content: {
              "application/json": {
                schema: {
                  type: "object",
                  required: ["reason"],
                  properties: { ticketIds: { type: "array", items: { type: "string" } }, reason: { type: "string", minLength: 3, maxLength: 200 } },
                },
              },
            },
          },
          responses: {
            200: order("El pedido, paid (parcial) o refunded"),
            403: error("No es admin"),
            409: error("ORDER_NOT_PAID o TICKETS_NOT_REFUNDABLE"),
          },
        },
      },
      "/payments/admin/reconcile": {
        post: {
          tags: ["Admin"],
          summary: "Reconciliación con Stripe: cobros succeeded de las últimas RECONCILE_HOURS horas sin su pedido pagado",
          security: [{ bearer: [] }],
          responses: { 200: { description: "{ data: { checked, paid, refunded, failed } }" }, 403: error("No es admin") },
        },
      },
      "/payments/admin/orders/expire": {
        post: {
          tags: ["Admin"],
          summary: "Ejecuta ahora el barrido (el mismo que corre cada minuto)",
          security: [{ bearer: [] }],
          responses: { 200: { description: "{ data: { expired, released, releasePending } }" }, 403: error("No es admin") },
        },
      },
      "/payments/tickets/mine": {
        get: {
          tags: ["Entradas"],
          summary: "Mis entradas: las que compré y las que están a mi nombre (mi correo), pagadas",
          security: [{ bearer: [] }],
          parameters: [
            { name: "when", in: "query", schema: { type: "string", enum: ["upcoming", "past"], default: "upcoming" } },
            { name: "page", in: "query", schema: { type: "integer", default: 1 } },
            { name: "limit", in: "query", schema: { type: "integer", default: 20, maximum: 50 } },
          ],
          responses: { 200: { description: "{ data: [entrada] } con X-Total-Count" }, 401: error("Sin sesión") },
        },
      },
      "/payments/tickets/{id}": {
        get: {
          tags: ["Entradas"],
          summary: "Una entrada: el comprador, su titular o el admin. qrToken (JWS EdDSA) solo si es valid",
          security: [{ bearer: [] }],
          parameters: [idParam],
          responses: { 200: { description: "{ data: entrada }" }, 404: error("TICKET_NOT_FOUND") },
        },
      },
      "/payments/tickets/{id}/holder": {
        patch: {
          tags: ["Entradas"],
          summary: "Cambia el titular (el comprador, hasta 24 h antes). Sube qrVersion: el QR anterior deja de valer",
          security: [{ bearer: [] }],
          parameters: [idParam],
          requestBody: { required: true, content: { "application/json": { schema: { $ref: "#/components/schemas/HolderInput" } } } },
          responses: {
            200: { description: "{ data: entrada } con el QR nuevo" },
            404: error("TICKET_NOT_FOUND"),
            409: error("HOLDER_CHANGE_CLOSED, TICKET_NOT_VALID, DUPLICATE_HOLDER, PROFILE_INCOMPLETE"),
          },
        },
      },
      "/payments/host/departures": {
        get: {
          tags: ["Guía"],
          summary: "Mis salidas que no han terminado, con vendidas y entradas (el admin, todas)",
          security: [{ bearer: [] }],
          responses: { 200: { description: "{ data: [{ departureId, experienceTitle, coverImage, startAt, endAt, sold, checkedIn, pendingPayment }] }" }, 403: error("Ni host ni admin") },
        },
      },
      "/payments/host/departures/{departureId}/attendees": {
        get: {
          tags: ["Guía"],
          summary: "La lista de asistentes: nombre, tipo y 4 últimos del documento y estado. Queda registrado quién la mira",
          security: [{ bearer: [] }],
          parameters: [{ name: "departureId", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "{ data: { attendees, counters } }" }, 404: error("DEPARTURE_NOT_FOUND (también si es de otro anfitrión)") },
        },
      },
      "/payments/check-ins": {
        post: {
          tags: ["Guía"],
          summary: "Check-in: el QR escaneado (token) o el código tecleado (ticketCode). Desde 2 h antes hasta el final",
          security: [{ bearer: [] }],
          requestBody: {
            required: true,
            content: { "application/json": { schema: { type: "object", properties: { token: { type: "string" }, ticketCode: { type: "string", example: "RTL-TKT-261220-7K2QX" } } } } },
          },
          responses: {
            200: { description: "{ data: { ticket: { holder: { fullName, documentType, documentLast4 } }, experience, counters } }" },
            400: error("QR_INVALID: firma, emisor, audiencia o caducidad"),
            403: error("No es el anfitrión de la salida"),
            404: error("TICKET_NOT_FOUND (por código)"),
            409: error("ALREADY_CHECKED_IN (con checkedInAt), QR_SUPERSEDED, CHECKIN_OUT_OF_WINDOW, TICKET_NOT_VALID"),
          },
        },
      },
      "/payments/check-ins/{ticketId}": {
        delete: {
          tags: ["Guía"],
          summary: "Deshace un check-in en los 10 minutos siguientes",
          security: [{ bearer: [] }],
          parameters: [{ name: "ticketId", in: "path", required: true, schema: { type: "string" } }],
          responses: { 200: { description: "{ data: { ticket, counters } }" }, 409: error("NOT_CHECKED_IN, CHECKIN_UNDO_EXPIRED") },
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
