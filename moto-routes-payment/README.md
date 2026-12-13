<a id="top"></a>

<img src="../docs/assets/banner-payment.svg" alt="Routly Pagos. Pedidos, Stripe, entradas y check-in." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-1b7a4e?style=flat-square&labelColor=0c2419&logo=nodedotjs&logoColor=c6f04d" alt="Node.js 20.19+">
  <img src="https://img.shields.io/badge/Express-5.2-1b7a4e?style=flat-square&labelColor=0c2419&logo=express&logoColor=c6f04d" alt="Express 5.2">
  <img src="https://img.shields.io/badge/Mongoose-9.10-1b7a4e?style=flat-square&labelColor=0c2419&logo=mongodb&logoColor=c6f04d" alt="Mongoose 9.10">
  <img src="https://img.shields.io/badge/Stripe-PaymentIntents-1b7a4e?style=flat-square&labelColor=0c2419&logo=stripe&logoColor=c6f04d" alt="Stripe PaymentIntents">
  <img src="https://img.shields.io/badge/QR-EdDSA_Ed25519-1b7a4e?style=flat-square&labelColor=0c2419" alt="QR firmados con Ed25519">
  <img src="https://img.shields.io/badge/tests-128_node:test-1b7a4e?style=flat-square&labelColor=0c2419" alt="128 tests con node:test">
</p>

El **servicio de pagos** de Routly: los pedidos, el cobro con Stripe, las entradas nominales con su QR, el check-in del guía y las ventas del panel, con sus reembolsos. Todo cuelga de `/payments` y llega por la gateway.

Las plazas de cada salida siguen siendo de la API. Este servicio se las pide por la red interna (`/internal/reservations`), y cada llamada es idempotente por el id del pedido: si se corta la red a mitad, se repite sin miedo. Cada colección tiene un solo dueño ([ADR 0001](../docs/adr/0001-servicio-de-pagos.md)).

Forma parte del monorepo de Routly. La visión general está en el [README de la raíz](../README.md), las plazas en la [API](../moto-routes-api/README.md#las-plazas-de-los-pedidos-internal), quien compra en la [web](../moto-routes-web/README.md) y las ventas en el [panel](../moto-routes-dashboard/README.md).

## Contenido

- [Lenguaje y librerías](#lenguaje-y-librerías)
- [Requisitos](#requisitos) · [Arrancar](#arrancar) · [Comandos](#comandos) · [Variables de entorno](#variables-de-entorno)
- [Arquitectura](#arquitectura) · [Estructura del proyecto](#estructura-del-proyecto) · [Colecciones](#colecciones)
- [Endpoints](#endpoints) · [La compra](#la-compra) · [Los estados](#los-estados) · [Lo que puede pasar](#lo-que-puede-pasar)
- [Entradas y check-in](#entradas-y-check-in) · [Ventas y reembolsos](#ventas-y-reembolsos) · [El webhook](#el-webhook)
- [Datos de ejemplo](#datos-de-ejemplo) · [Errores](#errores) · [Tests](#tests) · [Probarlo con Stripe](#probarlo-con-stripe) · [Limitaciones conocidas](#limitaciones-conocidas)

## Lenguaje y librerías

**JavaScript** con módulos ES (`"type": "module"`), sin TypeScript, como los demás servicios.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Express](https://expressjs.com) | 5.2 | Servidor HTTP; los errores de los controladores `async` llegan solos al `errorHandler` |
| [Mongoose](https://mongoosejs.com) | 9.10 | Modelos, índices y transacciones (el pedido, sus líneas, su pago y sus entradas, juntos) |
| [Stripe](https://github.com/stripe/stripe-node) | 23 | PaymentIntents, reembolsos, reconciliación y la firma del webhook |
| [jose](https://github.com/panva/jose) | 6.2 | Comprobar la sesión con el JWKS de auth y firmar los QR (JWS EdDSA) |
| [Zod](https://zod.dev) | 4.6 | Valida los body, los query params y la configuración |
| [helmet](https://helmetjs.github.io), [cors](https://github.com/expressjs/cors), [morgan](https://github.com/expressjs/morgan) | 8.3, 2.8, 1.12 | Cabeceras, CORS y el registro con el `X-Request-Id` |
| [swagger-ui-express](https://github.com/scottie1984/swagger-ui-express) | 5.0 | La documentación en `/payments/docs` (fuera de producción) |
| `node:test` | Node 20+ | Los tests |

## Requisitos

- Node.js 20.19 o superior
- MongoDB como **replica set** (el mismo que la API y auth: `moto_routes`)
- La API en marcha, con el mismo `INTERNAL_API_TOKEN` en los dos `.env`
- auth en marcha (su JWKS comprueba la sesión)
- Para cobrar: una cuenta de Stripe en modo de prueba. Sin ella, todo funciona menos pagar (503)

## Arrancar

```bash
cd moto-routes-payment
cp .env.example .env
npm install
npm run keys    # la clave Ed25519 de los QR, en keys/ (no se sube)
npm run dev     # http://localhost:3003/payments
```

`npm run dev` en la raíz lo arranca con los demás (y crea la clave si falta); `npm test` y `npm run check` en la raíz pasan también sus tests. Con todo en marcha, `http://localhost:3003/payments/ready` dice si llegan MongoDB y la API, y `http://localhost:3003/payments/docs` tiene todos los endpoints.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | El servicio en el puerto 3003; nodemon lo reinicia al guardar `src/` o el `.env` |
| `npm start` | El servicio tal cual (producción) |
| `npm run keys` | Crea `keys/tickets-private.pem`, la clave que firma los QR |
| `npm run reconcile` | La reconciliación con Stripe a mano (lo mismo que `POST /payments/admin/reconcile`) |
| `npm test` | Los tests con `node --test` (necesitan MongoDB como replica set; ver [Tests](#tests)) |

En la raíz: `npm run seed` carga los datos de ejemplo de la API y después los de pagos, `npm run seed:payments` solo los de pagos y `npm run migrate:payments` pasa los pedidos viejos de la API a este servicio (una vez, idempotente).

## Variables de entorno

Todas están comentadas en [`.env.example`](.env.example) y se comprueban con Zod al arrancar (`src/config/env.js`): un valor que no vale para el arranque con el nombre de la variable.

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `PORT` | `3003` | El puerto |
| `TRUST_PROXY` | `0` (`1` en el ejemplo) | Proxies delante: con la gateway, `1` |
| `MONGODB_URI` | `mongodb://localhost:27017/moto_routes?replicaSet=rs0` | La misma base de datos que la API y auth |
| `CORS_ORIGIN` | vacío | Orígenes del panel y la web (CORS en producción y la comprobación CSRF de la cookie) |
| `AUTH_JWKS_URL`, `JWT_ISSUER`, `JWT_AUDIENCE` | el JWKS de auth, `routly-auth`, `routly` | La sesión, como en la API |
| `COOKIE_SECURE` | `true` en producción | El nombre de la cookie de sesión (igual que en auth y la API) |
| `API_INTERNAL_URL` | `http://localhost:3000` | La API por la red interna |
| `INTERNAL_API_TOKEN` | sin definir | El secreto compartido con la API (32 caracteres o más). Sin él, comprar da 503 |
| `INTERNAL_API_TIMEOUT_MS` | `5000` | Lo que se espera a la API |
| `ORDER_HOLD_MINUTES` | `15` | Minutos con las plazas apartadas sin pagar (1 a 60) |
| `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` | sin definir | La clave secreta (`sk_test_...`) y el secreto del webhook (`whsec_...`). Sin ellas, 503 |
| `RECONCILE_HOURS` | `48` | Lo que mira atrás la reconciliación |
| `TICKET_PRIVATE_KEY`, `TICKET_PRIVATE_KEY_FILE` | `keys/tickets-private.pem` | La clave Ed25519 de los QR (mejor la variable en producción) |
| `TICKET_PREVIOUS_PUBLIC_KEY_FILE` | sin definir | Al rotar la clave: la pública anterior, para que sus QR sigan valiendo |
| `DOCUMENT_HASH_PEPPER` | sin definir | La huella HMAC del documento de los titulares. Sin él, comprar con titulares da 503 |

## Arquitectura

```
Web y panel ──▶ gateway :4000 ──▶ pagos :3003 (/payments) ──/internal──▶ API :3000 (plazas y titular)
                                       │
                                       └──▶ Stripe (PaymentIntents, reembolsos, webhook)
```

Cómo sigue una petición: **routes** (URL, sesión y validación) → **controllers** (fábricas, sin `try/catch`) → **services** (las reglas) → **repositories** (las consultas) → **models**. `app.js` exporta `createApp(...)`, que recibe todo lo de fuera (la configuración, las claves, la sesión, la API y Stripe) para que los tests lo cambien por falsos. `server.js` conecta, arranca y lanza cada minuto el barrido de pedidos caducados y el de entradas (no presentados y borrado del documento a los 30 días).

Reglas:

- **El importe lo pone el servidor**: sale del pedido (`totalCents`, que calcula la API al apartar las plazas), nunca de la web.
- **Una sola función da un pedido por pagado** (`markPaid`): la usan `/confirm`, el webhook y la reconciliación. Bloquea el pedido, así que si llegan a la vez van una detrás de otra.
- **Nunca importa código de la API ni de auth**: se hablan por HTTP. Lo único que lee de colecciones ajenas es la sesión (`users`, `roles` y `revokedtokens`, sin índices). Lo comprueba `architecture.test.js`.
- **El contrato con la API** está en [`contracts/`](../contracts) y lo pasan los tests de los dos lados.

## Estructura del proyecto

```
moto-routes-payment/
├── keys/                         La clave de los QR (npm run keys). En .gitignore
├── scripts/generate-keys.js      npm run keys
└── src/
    ├── server.js                 Conecta, arranca y lanza los barridos de cada minuto
    ├── app.js                    createApp(...): middlewares, routers y errorHandler, sin efectos al importarse
    ├── reconcile.js              npm run reconcile
    ├── clients/
    │   ├── stockClient.js        La API por /internal (apartar, confirmar, soltar y el titular)
    │   └── stripe.js             El cliente de Stripe (null sin clave: 503)
    ├── config/                   env.js (Zod), db.js (replica set) y keys.js (las claves de los QR)
    ├── models/                   order, orderItem, payment, ticket, stripeEvent, checkoutRequest,
    │                             holderLock, accessLog y session.models (solo lectura)
    ├── repositories/             Una por modelo: todas las consultas
    ├── services/
    │   ├── checkout.service.js   Del carrito al pedido: la saga con la API y la Idempotency-Key
    │   ├── holder.service.js     Los titulares: "Soy yo" (de la API) o a mano, y su documento
    │   ├── order.service.js      Leer, cancelar, el barrido y markPaid
    │   ├── payment.service.js    Stripe: intent, confirm, webhook, reembolsos y reconciliación
    │   ├── ticket.service.js     Mis entradas con su QR, cambiar el titular, el guía y el check-in
    │   ├── sales.service.js      Las ventas del panel: listado, detalle con su línea de tiempo, cifras y CSV
    │   └── order.presenter.js    Lo que se devuelve de un pedido (céntimos y euros, el documento enmascarado)
    ├── controllers/              checkout, order, payment, ticket, sales y system
    ├── routes/                   checkout, order, admin, tickets, host, checkIns, webhook y system
    ├── schemas/                  Los esquemas de Zod (pedido, titular, entrada y filtros de las ventas)
    ├── middlewares/              authenticate, validate, idempotencyKey, requestId y errorHandler
    ├── docs/openapi.js           /payments/docs
    ├── utils/                    codes (RTL-ORD-, RTL-TKT-), documentHash, identity, errors y transaction
    ├── testing/                  db.js (MongoDB temporal), fakeStockClient, fakeStripe, helpers y holders
    └── *.test.js                 Los tests de cada parte
```

## Colecciones

| Colección | Qué guarda |
|---|---|
| `orders` | El pedido: `code` (`RTL-ORD-…`), `state`, `stockState` (en qué punto están sus plazas en la API), comprador, `totalCents`, `refundedCents` y sus fechas |
| `order_items` | Sus líneas, con la foto de la salida que devolvió la API (título, SKU, fechas, precio): lo que se compró aunque la salida cambie |
| `payments` | Su pago (uno por pedido): estado, PaymentIntent, el último rechazo y `refunds` (cada reembolso con sus entradas, su motivo y si ya se soltaron sus plazas) |
| `tickets` | Una entrada por plaza: `code` (`RTL-TKT-…`), titular (nombre, correo, tipo y 4 últimos del documento, nunca el número), estado, `qrVersion` y el check-in |
| `stripe_events` | Los avisos de Stripe ya tratados (TTL 30 días): uno no se trata dos veces |
| `checkout_requests` | La `Idempotency-Key` de cada checkout: el doble clic da el mismo pedido |
| `holder_locks` | Un documento no se repite en una misma salida, ni con dos compras a la vez |
| `access_logs` | Quién ha visto datos de titulares de otros (RGPD): la lista de asistentes, un check-in o una entrada |

Los pedidos viejos de la API se pasaron con `npm run migrate:payments`; los que no llevan `stockState` no se ven aquí (`OWN_ORDERS`).

## Endpoints

Con sesión salvo los marcados. Responden `{ data }`; los listados llevan `X-Total-Count`, `X-Page` y `X-Limit`.

| Método | Ruta | Quién | Qué hace |
|---|---|---|---|
| GET | `/payments/health`, `/payments/ready` | sin sesión | Vivo; listo (MongoDB y la API responden) |
| GET | `/payments/.well-known/jwks.json` | sin sesión | La clave pública de los QR, para comprobarlos sin conexión |
| POST | `/payments/checkout` | rider, host | Crea el pedido desde el carrito con un titular por plaza: `{ expectedTotal, holders }` y `Idempotency-Key`. Aparta las plazas `ORDER_HOLD_MINUTES` |
| GET | `/payments/orders/mine` | cualquiera | Mis compras, paginadas |
| GET | `/payments/orders/:id` | el dueño o el admin | Un pedido con líneas, pago y entradas |
| PATCH | `/payments/orders/:id/cancel` | el dueño | Cancela un pedido sin pagar: las plazas vuelven a la salida |
| POST | `/payments/orders/:id/intent` | rider, host | El PaymentIntent del pedido (siempre el mismo): `{ clientSecret, amountCents, currency, expiresAt }` |
| POST | `/payments/orders/:id/confirm` | rider, host | Pregunta a Stripe y, si está cobrado, da el pedido por pagado; 202 si el banco aún lo procesa |
| POST | `/payments/webhook` | Stripe (firma, sin sesión) | Los avisos de Stripe |
| GET | `/payments/tickets/mine` | cualquiera | Mis entradas: las que compré y las que están a mi nombre (próximas o pasadas) |
| GET | `/payments/tickets/:id` | comprador, titular o admin | Una entrada, con su `qrToken` si es válida |
| PATCH | `/payments/tickets/:id/holder` | el comprador | Cambia el titular hasta 24 h antes; el QR anterior deja de valer |
| GET | `/payments/host/departures` | host, admin | Mis salidas que no han terminado, con vendidas, dentro y sin pagar |
| GET | `/payments/host/departures/:departureId/attendees` | host dueño, admin | La lista de asistentes (queda registrado quién la mira) |
| POST | `/payments/check-ins` | host dueño, admin | Check-in con el QR (`token`) o el código (`ticketCode`), desde 2 h antes hasta el final |
| DELETE | `/payments/check-ins/:ticketId` | host dueño, admin | Deshace un check-in en los 10 minutos siguientes |
| GET | `/payments/admin/orders` | admin | Las ventas, con filtros: `state`, `q` (código, nombre o correo), `from` y `to` (días de Madrid) |
| GET | `/payments/admin/orders.csv` | admin | El mismo listado en CSV (`;` y coma decimal, UTF-8 con BOM, hasta 5.000 filas) |
| GET | `/payments/admin/orders/stats` | admin | Las cifras de lo cobrado en el rango: bruto, reembolsado, neto, entradas, pedido medio, por día y por estado |
| GET | `/payments/admin/orders/:id` | admin | Una venta con sus entradas, su check-in y la línea de tiempo |
| POST | `/payments/admin/orders/:id/refund` | admin | Reembolsa un pedido pagado, entero o unas entradas (`ticketIds`), con su `reason` |
| POST | `/payments/admin/orders/expire` | admin | El barrido de caducados, ahora |
| POST | `/payments/admin/reconcile` | admin | La reconciliación con Stripe |

## La compra

```mermaid
sequenceDiagram
    participant W as Web
    participant P as Pagos
    participant A as API
    participant S as Stripe
    W->>P: POST /payments/checkout { expectedTotal, holders } + Idempotency-Key
    P->>A: POST /internal/reservations (aparta las plazas, vacía el carrito)
    Note over P: transacción: pedido pending, líneas, pago y entradas pending_payment
    P-->>W: 201 pedido (expiresAt = +15 min)
    W->>P: POST /payments/orders/:id/intent
    P->>S: paymentIntents.create (clave order-<id>-intent)
    P-->>W: clientSecret
    W->>S: confirmPayment (Payment Element, 3D Secure si hace falta)
    W->>P: POST /payments/orders/:id/confirm
    P->>S: paymentIntents.retrieve
    Note over P: markPaid: pedido paid, entradas valid
    P->>A: POST /internal/reservations/:orderId/confirm
    P-->>W: 200 pedido paid
    S--)P: POST /payments/webhook (payment_intent.succeeded): el mismo markPaid, ya no hace nada
```

El checkout es una **saga**: primero la API aparta las plazas y después este servicio guarda el pedido. Si lo segundo falla, suelta las plazas (`compensation`); si la API no responde al soltar, el pedido queda `release_pending` y el barrido de cada minuto lo reintenta. La red de seguridad de la API suelta además las reservas que nadie ha confirmado a tiempo.

## Los estados

| Pedido | Su pago | Sus entradas | Las plazas en la API |
|---|---|---|---|
| `pending` | `pending`, `processing` o `failed` (se puede probar otra tarjeta) | `pending_payment` | Apartadas (`held`) |
| `paid` | `paid` o `partially_refunded` | `valid`, `checked_in`, `no_show` o `refunded` | Vendidas (`confirmed` o `partially_released`) |
| `refunded` | `refunded` | `refunded` (o ya usadas) | Devueltas (`released`) |
| `expired` | `cancelled` | `expired` | Devueltas |
| `cancelled` | `cancelled` | `cancelled` | Devueltas |

Un pago que llega después de caducar se confirma si las plazas aún caben (`late`); si no, se reembolsa solo (una vez, con la clave `refund-<pi>`) y la respuesta es `409 PAYMENT_REFUNDED`.

## Lo que puede pasar

| Caso | Qué pasa |
|---|---|
| Doble clic en "Pagar" o recargar | Un PaymentIntent por pedido (clave de Stripe `order-<id>-intent`): nunca dos cobros |
| Doble clic al crear el pedido | La `Idempotency-Key` del checkout: el mismo pedido |
| El precio cambió | `409 CART_TOTAL_CHANGED`: la web recarga el carrito |
| El banco tarda | `/confirm` da 202 con el pago en `processing`; lo cierra el webhook |
| Cierra la pestaña nada más pagar | Lo confirma el webhook (o, si se perdió, la reconciliación) |
| `/confirm`, el webhook y la reconciliación a la vez | `markPaid` bloquea el pedido: se confirma una vez |
| La API no responde | `503 STOCK_UNAVAILABLE`; nada a medias: la saga lo deshace o el barrido lo reintenta |
| Stripe no responde | `502 PAYMENT_PROVIDER_ERROR`: se puede reintentar |

## Entradas y check-in

Cada plaza es una **entrada a nombre de su titular**, que se elige en el checkout: "Soy yo" (los datos del perfil, que da la API con el documento descifrado) o escrito a mano (DNI y NIE con su letra validada). Del documento se guardan el tipo, los 4 últimos caracteres y una huella HMAC (`DOCUMENT_HASH_PEPPER`) para no repetirlo en una salida; el número nunca. A los 30 días de la salida el barrido borra también eso.

El **QR** no se guarda: se firma al pedir la entrada (JWS EdDSA con `{ tid, did, v }`, sin datos personales). `v` es `qrVersion`, que sube al cambiar de titular: el QR anterior deja de valer (`QR_SUPERSEDED`). El guía escanea en la web (`/guia/salidas/:id`) o teclea el código; el check-in vale desde 2 h antes hasta el final de la salida, se puede deshacer en 10 minutos y lo que no entra pasa a `no_show` al terminar.

## Ventas y reembolsos

El panel (Ventas) usa `/payments/admin/orders...`: el listado con filtros y paginado, las cifras del periodo, el CSV con los mismos filtros y el detalle con su **línea de tiempo**, que sale de lo que ya se guarda (no hay colección de eventos): creado, pago rechazado, pagado, caducado, cancelado, cada reembolso con su motivo y sus entradas, cada check-in y los no presentados.

Un **reembolso** es de un pedido pagado, entero (todas las entradas que siguen válidas) o de unas entradas, siempre con motivo:

1. Stripe devuelve el importe de esas entradas, con una clave fija por pedido y entradas: repetirlo, o dos a la vez, da el mismo reembolso.
2. En una transacción, las entradas pasan a `refunded`, el reembolso se apunta en el pago (`partially_refunded` o `refunded`) y el pedido suma `refundedCents` (y pasa a `refunded` si no queda ninguna válida).
3. La API suelta esas plazas (`release` con `releaseId` = el id del reembolso). Si no responde, el barrido lo reintenta.

Una entrada ya usada (`checked_in`) no se reembolsa (`409 TICKETS_NOT_REFUNDABLE`).

## El webhook

`POST /payments/webhook` no lleva sesión: lo llama Stripe, y lo que prueba que es Stripe es `Stripe-Signature`, calculada sobre el body tal cual llega. Por eso este router va **antes** de `express.json`, con el body en bruto, y la gateway lo deja pasar sin sesión y sin tocarlo.

| Evento | Qué hace |
|---|---|
| `payment_intent.succeeded` | `markPaid`, o el reembolso si pagó tarde sin plazas |
| `payment_intent.processing` | El pago pasa a `processing` |
| `payment_intent.payment_failed` | El pago pasa a `failed`, con el motivo en `lastError` |
| Cualquier otro | Nada (200) |

Cada evento se guarda en `stripe_events` en la misma transacción que su cambio: el repetido no hace nada. Si algo falla, 500 y Stripe lo reintenta.

## Datos de ejemplo

`npm run seed` en la raíz carga primero los datos de la API y después los de pagos (`scripts/seed-payments.mjs`), coherentes con las plazas que deja la API (`seat_reservations`):

- el pedido pagado de Marta (11 entradas en dos salidas: la primera de cada una a su nombre y las demás de acompañantes), con una entrada reembolsada (la plaza vuelve a la salida, como un reembolso de verdad);
- tres pedidos ya cerrados en otras salidas, con su reserva `released`: uno reembolsado entero, uno caducado y uno cancelado.

Borra antes las colecciones de pagos y se puede repetir: deshace su propio reembolso de ejemplo, así `check:integrity` de la API sigue sin hallazgos. Pide confirmación; `-- --yes` no pregunta. Ningún pago es real: los ids de Stripe son de mentira (`pi_seed_…`).

## Errores

Con el formato de los demás servicios (`{ statusCode, error, message, code?, details? }`). Los `code` propios:

| `code` | Código | Cuándo |
|---|---|---|
| `ORDER_NOT_FOUND`, `TICKET_NOT_FOUND`, `DEPARTURE_NOT_FOUND` | 404 | No existe (o no es suyo) |
| `ORDER_NOT_PENDING`, `ORDER_EXPIRED` | 409 | El pedido ya no se puede pagar ni cancelar |
| `PAYMENT_NOT_STARTED`, `PAYMENT_NOT_COMPLETED`, `PAYMENT_CANCELLED`, `PAYMENT_MISMATCH`, `PAYMENT_REFUNDED` | 409 | Ver [Lo que puede pasar](#lo-que-puede-pasar) |
| `PAYMENT_FAILED` | 402 | Tarjeta rechazada |
| `ORDER_NOT_PAID`, `TICKETS_NOT_REFUNDABLE` | 409 | Reembolsar algo que no está pagado o ya no se puede |
| `TICKET_NOT_VALID`, `HOLDER_CHANGE_CLOSED` | 409 | Cambiar el titular de una entrada usada, devuelta o a menos de 24 h |
| `ALREADY_CHECKED_IN`, `CHECKIN_OUT_OF_WINDOW`, `QR_SUPERSEDED`, `NOT_CHECKED_IN`, `CHECKIN_UNDO_EXPIRED` | 409 | El check-in y deshacerlo |
| `DUPLICATE_HOLDER` | 409 | Ese documento ya tiene entrada en la salida |
| `QR_INVALID` | 400 | Un QR que no es de Routly |
| `STOCK_UNAVAILABLE` | 503 | La API no responde |
| `PAYMENTS_UNAVAILABLE`, `WEBHOOK_UNAVAILABLE`, `PII_UNAVAILABLE` | 503 | Falta la clave de Stripe, el secreto del webhook o el de los documentos |
| `PAYMENT_PROVIDER_ERROR` | 502 | Stripe ha fallado |

Los del carrito y las plazas (`CART_TOTAL_CHANGED`, `NOT_ENOUGH_SEATS`, `OWN_EXPERIENCE`...) los da la API y pasan tal cual.

## Tests

```bash
npm test
```

128 tests. Los de pedidos, pagos, entradas y ventas usan **MongoDB de verdad** (las transacciones): una base de datos temporal por archivo en `MONGODB_TEST_URI` (por defecto `mongodb://localhost:27017/?replicaSet=rs0`), que se borra al terminar. La API es `testing/fakeStockClient.js` (con el mismo contrato), Stripe es `testing/fakeStripe.js` (guarda en memoria, respeta las claves de idempotencia y firma los webhooks con el SDK real) y la sesión va en memoria.

| Test | Qué prueba |
|---|---|
| `app.test.js` | La salud, `/ready`, el JWKS de los QR, Swagger, el `X-Request-Id` y el formato de error (404, 401 sin sesión, JSON roto y 413) |
| `architecture.test.js` | La regla del ADR: no importa código de otros servicios y solo lee `users`, `roles` y `revokedtokens` |
| `checkout.test.js` | La saga: titulares, `Idempotency-Key`, el total que cambió, la API caída y la compensación |
| `orders.test.js` | Leer, cancelar y el barrido de caducados (con la API que no responde y el reintento) |
| `stripe.test.js` | El PaymentIntent, confirmar, el webhook firmado, el pago tardío, los reembolsos del admin y la reconciliación |
| `tickets.test.js` | Mis entradas, el QR, cambiar el titular, el guía, el check-in, deshacerlo y los barridos |
| `sales.test.js` | Las ventas: filtros por estado, texto y días de Madrid, el detalle con su línea de tiempo, las cifras y el CSV (sin fórmulas) |
| `middlewares/authenticate.test.js`, `config/*.test.js`, `clients/stockClient.test.js`, `utils/identity.test.js` | La sesión, la configuración, las claves, el cliente de la API contra el contrato y la validación de DNI y NIE |

## Probarlo con Stripe

1. Pon tu clave secreta de prueba en `.env` (`STRIPE_SECRET_KEY=sk_test_...`) y la publicable en la web (`environment.development.ts`).
2. Para el webhook, con la [Stripe CLI](https://docs.stripe.com/stripe-cli): `stripe listen --forward-to localhost:3003/payments/webhook`. Pon el `whsec_...` que imprime en `STRIPE_WEBHOOK_SECRET` y reinicia.
3. Paga en la web con `4242 4242 4242 4242` (bien), `4000 0025 0000 3155` (3D Secure) o `4000 0000 0000 9995` (rechazada), con cualquier fecha futura y un CVC de 3 cifras.
4. En el panel, Ventas: el pedido, su línea de tiempo y el reembolso (aparece también en el Dashboard de Stripe).

## Limitaciones conocidas

- **Una sola moneda** (EUR) y un solo proveedor (Stripe).
- **Los barridos corren en el propio proceso**: con dos instancias, los dos barren (es seguro, cada pedido va en su transacción, pero trabajan dos veces).
- **El CSV se corta a 5.000 filas** (`X-Truncated: true`): para más, filtra por fechas.
- **No manda correos**: ni la confirmación de la compra ni las entradas.

<p align="right"><a href="#top">Volver arriba</a></p>
