<a id="top"></a>

<img src="../docs/assets/banner-gateway.svg" alt="Routly Gateway. La única puerta de entrada, con HTTPS." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-1b7a4e?style=flat-square&labelColor=0c2419&logo=nodedotjs&logoColor=c6f04d" alt="Node.js 20.19+">
  <img src="https://img.shields.io/badge/Express-5.3-1b7a4e?style=flat-square&labelColor=0c2419&logo=express&logoColor=c6f04d" alt="Express 5.3">
  <img src="https://img.shields.io/badge/http--proxy--middleware-3.0-1b7a4e?style=flat-square&labelColor=0c2419" alt="http-proxy-middleware 3.0">
  <img src="https://img.shields.io/badge/HTTPS-TLS-1b7a4e?style=flat-square&labelColor=0c2419&logo=letsencrypt&logoColor=c6f04d" alt="HTTPS">
  <img src="https://img.shields.io/badge/JWT-RS256_+_JWKS-1b7a4e?style=flat-square&labelColor=0c2419&logo=jsonwebtokens&logoColor=c6f04d" alt="JWT RS256 con JWKS">
  <img src="https://img.shields.io/badge/tests-100_node:test-1b7a4e?style=flat-square&labelColor=0c2419" alt="100 tests con node:test">
</p>

La **API gateway** de Routly: la única puerta de entrada, con HTTPS. Reparte cada petición a su servicio por el prefijo, sin reescribir la ruta, y sirve la web y el panel, cada uno en su nombre. Por el camino pone un id a cada petición, la registra, limpia las cabeceras que se inventa el cliente, pone límites y comprueba que el token es auténtico antes de molestar a la API.

El navegador solo habla con ella: la API, auth, la IA y pagos quedan en la red interna.

Forma parte del monorepo de Routly. La visión general del proyecto está en el [README de la raíz](../README.md#la-api-gateway), y los servicios a los que reparte en la [API](../moto-routes-api/README.md), [auth](../moto-routes-auth/README.md), la [IA](../moto-routes-ai/README.md) y [pagos](../moto-routes-payment/README.md).

## Contenido

- [Lenguaje y librerías](#lenguaje-y-librerías)
- [Requisitos](#requisitos) · [Arrancar](#arrancar) · [Comandos](#comandos) · [Variables de entorno](#variables-de-entorno)
- [Arquitectura](#arquitectura) · [Estructura del proyecto](#estructura-del-proyecto)
- [Direcciones y reparto](#direcciones-y-reparto) · [Qué hace con cada petición](#qué-hace-con-cada-petición) · [El token en la puerta](#el-token-en-la-puerta)
- [El certificado](#el-certificado) · [Las builds en vez de ng serve](#las-builds-en-vez-de-ng-serve)
- [Errores](#errores) · [Tests](#tests) · [Limitaciones conocidas](#limitaciones-conocidas)

## Lenguaje y librerías

**JavaScript** con módulos ES (`"type": "module"`), sin TypeScript, como los demás servicios. Pocas dependencias: el proxy, los límites y comprobar el token.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Express](https://expressjs.com) | 5.3 | Servidor HTTP y la cadena de middlewares |
| [http-proxy-middleware](https://github.com/chimurai/http-proxy-middleware) | 3.0 | Reenviar a cada servicio en streaming (también el SSE del chat y el WebSocket del live reload) |
| [jose](https://github.com/panva/jose) | 6.2 | Comprobar el token con el JWKS de auth |
| [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit) | 8.7 | Límites por IP |
| [Zod](https://zod.dev) | 4.6 | Valida la configuración |
| [dotenv](https://github.com/motdotla/dotenv) | 18 | Lee el `.env` |
| [selfsigned](https://github.com/jfromaniello/selfsigned) | 5.5 | El certificado de desarrollo (`npm run certs`) |
| `node:https`, `node:test` | Node 20+ | El servidor HTTPS y los tests |

## Requisitos

- Node.js 20.19 o superior
- Los cuatro servicios en marcha (API en 3000, IA en 3001, auth en 3002 y pagos en 3003) y los dos `ng serve` (web en 4300 y panel en 4200), o sus builds
- `TRUST_PROXY=1` en el `.env` de auth, la API, la IA y pagos (ver abajo)

## Arrancar

```bash
cd moto-routes-gateway
cp .env.example .env
npm install
npm run certs   # el certificado de desarrollo, en certs/ (no se sube)
npm run dev     # https://routly.localhost:4000 y https://panel.routly.localhost:4000
```

`npm run dev` en la raíz la arranca junto a los demás (y crea el certificado si falta); `npm test` y `npm run check` en la raíz pasan también sus tests.

Con todo en marcha, abre `https://routly.localhost:4000`, o `https://routly.localhost:4000/gateway/ready` para ver si llegan los cuatro servicios.

**Los servicios, detrás de la gateway**: pon `TRUST_PROXY=1` en el `.env` de auth, la API, la IA y pagos. Así leen el protocolo y el nombre de `X-Forwarded-Proto` y `X-Forwarded-Host`, la comprobación del `Origin` (CSRF) acepta `https://routly.localhost:4000` y el límite de intentos cuenta la IP real. Sin eso, el login por la gateway da **403 `Request origin not allowed`**.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | La gateway en el puerto 4000; nodemon la reinicia al guardar `src/` o el `.env` |
| `npm start` | La gateway tal cual (producción) |
| `npm run certs` | Crea el certificado autofirmado en `certs/` |
| `npm test` | Los tests con `node --test`, con servicios falsos |

## Variables de entorno

Todas están comentadas en [`.env.example`](.env.example) y se comprueban con Zod al arrancar (`src/config/env.js`).

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `PORT` | `4000` | El puerto de la gateway |
| `HTTPS` | `true` | `false` solo para depurar |
| `TLS_CERT_FILE`, `TLS_KEY_FILE` | `certs/cert.pem`, `certs/key.pem` | El certificado |
| `HTTP_PORT` | sin definir | Un puerto HTTP que solo redirige a HTTPS |
| `WEB_HOST`, `PANEL_HOST` | `routly.localhost`, `panel.routly.localhost` | El nombre de cada frontal |
| `WEB_URL`, `PANEL_URL` | `http://localhost:4300`, `http://localhost:4200` | Su `ng serve` en desarrollo |
| `WEB_DIST`, `PANEL_DIST` | sin definir | La carpeta de su build. Si se pone, manda sobre la URL |
| `API_URL`, `AUTH_URL`, `AI_URL`, `PAYMENT_URL` | `http://127.0.0.1:3000`, `:3002`, `:3001`, `:3003` | Dónde está cada servicio, por la red interna |
| `UPSTREAM_TIMEOUT_MS` | `15000` | Milisegundos sin recibir nada de un servicio antes del 504 |
| `AI_TIMEOUT_MS` | `90000` | Lo mismo para la IA (los textos tardan hasta ~75 s). Es de inactividad: el chat en streaming no caduca |
| `HEALTH_TIMEOUT_MS` | `2000` | Lo que espera `/gateway/ready` a cada `/health` |
| `AUTH_JWKS_URL` | el JWKS de `AUTH_URL` | La clave pública de auth |
| `JWT_ISSUER`, `JWT_AUDIENCE` | `routly-auth`, `routly` | Los mismos que en auth y la API |
| `RATE_LIMIT_WINDOW_MS`, `RATE_LIMIT_MAX` | 1 min, 300 | El límite general por IP |
| `AI_RATE_LIMIT_WINDOW_MS`, `AI_RATE_LIMIT_MAX` | 10 min, 30 | El de lo que gasta cuota de la IA |
| `CHECKOUT_RATE_LIMIT_WINDOW_MS`, `CHECKOUT_RATE_LIMIT_MAX` | 1 min, 10 | El de crear pedidos (`POST /payments/checkout`) |
| `CHECKIN_RATE_LIMIT_WINDOW_MS`, `CHECKIN_RATE_LIMIT_MAX` | 1 min, 60 | El del check-in del guía (`/payments/check-ins`), por usuario (el `sub` del token) o por IP sin sesión |
| `MAX_BODY_BYTES` | `1048576` (1 MB) | Tope del cuerpo (413) |
| `ACCESS_LOG` | sí | El registro de acceso |

## Arquitectura

```
Navegador ──HTTPS──▶ gateway :4000 ──HTTP──▶ API :3000   (/api, /health)
                         │                 ▶ auth :3002  (/auth)
                         │                 ▶ IA :3001    (/ai)
                         │                 ▶ pagos :3003 (/payments)
                         └── por el nombre ▶ web :4300 / panel :4200 (o sus builds)
```

`app.js` exporta `createApp({ config, fetch, log })`, que no tiene efectos al importarse: monta la cadena de middlewares, los proxies y los frontales. `server.js` lee la configuración y el certificado, y `servers.js` levanta el servidor HTTPS (con los WebSocket) y, si se pide, el de redirección. Los tests montan la misma app contra servicios falsos.

Reglas:

- **No reescribe rutas**: `/api/shop/experiences` llega a la API como `/api/shop/experiences`. Cada servicio tiene ya su prefijo.
- **No lee cuerpos**: los reenvía en streaming. Así el webhook de Stripe llega byte a byte y la firma vale.
- **Nunca dice a los servicios quién es el usuario**: reenvía el token tal cual y la API lo comprueba otra vez.
- **Responde como los servicios**: mismo formato de error y mismos 401, porque los interceptores del panel y la web cuentan con ello.

## Estructura del proyecto

```
moto-routes-gateway/
├── certs/                     El certificado (npm run certs o mkcert). En .gitignore
├── scripts/generate-certs.js  npm run certs
└── src/
    ├── server.js              Lee la config y el certificado, y arranca
    ├── servers.js             El servidor HTTPS (con los WebSocket) y el de redirección
    ├── app.js                 createApp({ config, fetch, log }): sin efectos al importarse
    ├── config/
    │   ├── env.js             La configuración, con Zod
    │   └── policies.js        Qué rutas exigen sesión (POLICIES) y las excepciones (PUBLIC)
    ├── middlewares/
    │   ├── requestId.js       X-Request-Id
    │   ├── accessLog.js       Una línea JSON por petición
    │   ├── cleanHeaders.js    Fuera los X-Forwarded-* y las cabeceras de identidad del cliente
    │   ├── bodyLimit.js       El tope del cuerpo por Content-Length
    │   ├── rateLimit.js       Los límites por IP (general y de la IA) y HSTS
    │   ├── gateAuth.js        El token en la puerta
    │   └── errorHandler.js    El formato de error común
    ├── proxy/
    │   ├── serviceProxy.js    El proxy de cada servicio (502, 504, SSE)
    │   └── frontends.js       La web y el panel por su nombre: ng serve o su build
    ├── routes/health.js       /gateway/health y /gateway/ready
    ├── utils/errors.js
    └── testing/
        ├── helpers.js         Servicios falsos (node:http en puertos libres) y la gateway de los tests
        └── tokens.js          Claves y tokens de prueba, como los de auth
```

## Direcciones y reparto

| Dirección | Qué es |
|---|---|
| `https://routly.localhost:4000` | La web pública |
| `https://panel.routly.localhost:4000` | El panel |

Los nombres `*.localhost` apuntan siempre a tu equipo, sin tocar el archivo `hosts`. Y como el navegador guarda las cookies por nombre (no por puerto), **la web y el panel tienen cada uno su propia sesión**: puedes estar como rider en la web y como admin en el panel a la vez.

| Petición | Va a |
|---|---|
| `/api/**` y `/health` | API (`API_URL`, 3000). `/health` sigue siendo el de la API: el indicador de conexión del panel lo usa |
| `/auth/**` | Auth (`AUTH_URL`, 3002) |
| `/ai/**` | IA (`AI_URL`, 3001) |
| `/payments/**` | Pagos (`PAYMENT_URL`, 3003). `/internal` (la API para pagos) no se reparte: 404 |
| `/gateway/health` | La propia gateway: está viva |
| `/gateway/ready` | La gateway pregunta al `/health` de los cuatro: 200 si contestan todos, 503 si no, con el estado de cada uno |
| Lo demás, en `routly.localhost` | La web: su `ng serve` (`WEB_URL`, 4300) con el live reload por WebSocket, o su build si hay `WEB_DIST` |
| Lo demás, en `panel.routly.localhost` | El panel: su `ng serve` (`PANEL_URL`, 4200) o su build (`PANEL_DIST`) |
| Lo demás, en otro nombre | 421 con el formato de error común |

Un prefijo parecido no cuenta: `/apix` no es `/api`.

## Qué hace con cada petición

En este orden:

1. **HSTS**, solo en producción (en `localhost`, con un certificado autofirmado, dejaría el navegador sin el botón de "Continuar").
2. **`X-Request-Id`**: respeta el del cliente si es un UUID; si no, crea uno. Llega al servicio y vuelve en la respuesta.
3. **Registro**: una línea JSON por petición (hora, id, método, ruta **sin query**, servicio, estado y ms). Nunca `Cookie`, `Authorization`, `Set-Cookie` ni cuerpos.
4. **Limpia las cabeceras**: borra los `X-Forwarded-*`, `Forwarded` y `X-Real-IP` que mande el cliente (pone los suyos) y cualquier cabecera de identidad (`X-User-*`, `X-Auth-*`...). Deja pasar `Stripe-Signature` e `Idempotency-Key`.
5. **Tope del cuerpo** por `Content-Length` (`MAX_BODY_BYTES`, 413). El cuerpo no se lee: se reenvía en streaming.
6. **Límites por IP** en `/api`, `/auth`, `/ai` y `/payments`: uno general (`RATE_LIMIT_MAX`, 300 por minuto), uno para crear pedidos (`POST /payments/checkout`, `CHECKOUT_RATE_LIMIT_MAX`, 10 por minuto), uno para el check-in del guía (`/payments/check-ins`, `CHECKIN_RATE_LIMIT_MAX`, 60 por minuto y por usuario) y otro más estricto para lo que gasta cuota de la IA, el chat, los textos y los resúmenes de opiniones (`AI_RATE_LIMIT_MAX`, 30 cada 10 minutos). El tiempo, las paradas y el mapa no cuentan en el de la IA, y los frontales no cuentan en ninguno. Al pasarse, 429 con `Retry-After`. Los límites del login siguen en auth.
7. **El token en la puerta** (ver abajo).
8. **Reenvía** con `http-proxy-middleware`: método, ruta, query, cabeceras (`Cookie` y `Authorization` incluidas) y cuerpo, tal cual. La respuesta vuelve igual: el `Set-Cookie` de auth sin tocar (mismo `Path` y sin `Domain`), el `Idempotent-Replayed` del carrito y el chat de la IA (SSE) evento a evento, sin buffer ni compresión.

## El token en la puerta

La gateway comprueba que el token es **auténtico** con la clave pública de auth (su JWKS, descargado una vez y guardado; con un `kid` nuevo lo vuelve a pedir): firma RS256, emisor, audiencia y caducidad. Lo lee como la API: primero `Authorization: Bearer`, si no la cookie `routly_session` (o `__Secure-routly_session`).

No mira la base de datos: la lista negra, que el usuario siga activo, su rol y la propiedad del recurso los sigue comprobando la API. Un rider que pide `/api/users` pasa la puerta y la API le responde 403.

Qué rutas exigen sesión lo dice [`src/config/policies.js`](src/config/policies.js):

| Exigen sesión | Públicas |
|---|---|
| Cualquier `POST`, `PUT`, `PATCH` o `DELETE` en `/api` | El resto de `GET` de `/api`, incluidos `/api/shop`, las fotos de las opiniones y `/api/docs` |
| Todo `/api/users`, `/api/roles` y `/api/profile` | El webhook de Stripe (`POST /payments/webhook`): lo protege su firma, que comprueba pagos |
| `GET /api/*/inactives` y `/api/*/deleted` | Login, registro, refresh y logout de auth, y su JWKS |
| `GET /api/reviews` (todas las opiniones, del panel) y "mi opinión" de la tienda | Toda la IA (`/ai`), salvo `/ai/admin` |
| Todo `/api/cart`, también al leer | `/health` y `/gateway/*` |
| `/ai/admin` (la salud del producto, del panel) | Un `OPTIONS` (CORS), siempre |
| `GET /auth/me`, `POST /auth/logout-all` y `PATCH /auth/password` | La clave pública de los QR (`/payments/.well-known/jwks.json`) y `/payments/health` y `/ready` |
| Todo `/payments` (pedidos, pagos y entradas), con cualquier método | |

Las excepciones de `PUBLIC` (el webhook, la clave de los QR y la salud de pagos) ganan a la tabla. Un test (`policies.test.js`) lee las rutas de la API, de auth y de pagos y falla si alguna exige sesión allí y no en la tabla, o al revés.

Responde **exactamente como la API**:

| | Ruta que exige sesión | Ruta pública |
|---|---|---|
| Sin token | 401 sin `code` | Pasa |
| Token válido | Pasa | Pasa |
| Caducado | 401 `TOKEN_EXPIRED` → el frontal renueva con `/auth/refresh` | Por cookie, pasa como anónimo; por `Authorization`, 401 |
| Firma mala, otro emisor o audiencia, basura | 401 `TOKEN_INVALID` → el frontal cierra la sesión | Por cookie, pasa; por `Authorization`, 401 |
| Auth no responde (sin JWKS) | 503: el token puede ser bueno, así que el frontal no cierra la sesión | Pasa: lo público no depende de auth |

En una ruta pública la cookie vieja no se borra: llega a la API, que hace su `optionalAuth`, y la renueva o la borra auth.

## El certificado

`npm run certs` crea uno **autofirmado** para `localhost`, `routly.localhost` y `panel.routly.localhost`, válido un año. El navegador avisará la primera vez en cada nombre ("La conexión no es privada"): **Configuración avanzada → Continuar**.

Para que no avise, crea uno de confianza con [mkcert](https://github.com/FiloSottile/mkcert) en la misma ruta, y la gateway lo usa tal cual:

```bash
mkcert -install
mkcert -cert-file certs/cert.pem -key-file certs/key.pem localhost routly.localhost panel.routly.localhost 127.0.0.1 ::1
```

`HTTP_PORT=8080` abre además un puerto HTTP que solo redirige a HTTPS (a uno de nuestros nombres, nunca al que diga el `Host`). `HTTPS=false` arranca en HTTP, solo para depurar.

## Las builds en vez de `ng serve`

Con `WEB_DIST` o `PANEL_DIST` apuntando a la carpeta de su `ng build` (`../moto-routes-web/dist/moto-routes-web/browser`), la gateway sirve los archivos ella misma:

- Los que llevan hash en el nombre, con caché de un año; el resto, revalidando.
- Cualquier ruta de la app (`/experiencias/costa`), con su `index.html` y sin caché.
- Un archivo que no existe (`/logo.png`) es un 404, no el `index.html`, y nunca sale de la carpeta.

## Errores

Con el mismo formato que los servicios (`{ statusCode, error, message }`):

| Caso | Respuesta |
|---|---|
| El servicio (o el `ng serve`) está caído | 502 `The <servicio> service is not available` |
| No contesta en `UPSTREAM_TIMEOUT_MS` (la IA, en `AI_TIMEOUT_MS`) | 504 `The <servicio> service took too long to answer` |
| Cuerpo demasiado grande | 413 |
| Demasiadas peticiones | 429, con `Retry-After` |
| Token que no vale, en la puerta | 401 (ver arriba) |
| Auth no responde en una ruta que exige sesión | 503 |
| Un nombre que no es de nadie | 421 |
| Ruta que no es de nadie | 404 |

Los errores del propio servicio (un 401 con su `code`, un 403, un 409 del carrito...) pasan tal cual.

## Tests

```bash
npm test
```

91 tests. Arrancan servicios falsos (`node:http` en puertos libres) que devuelven lo que les llega, y un WebSocket de eco: así se comprueba qué reenvía la gateway sin red ni servicios reales.

| Test | Qué prueba |
|---|---|
| `app.test.js` | El reparto por prefijo: la query intacta, `/apix` no es `/api`, método, cuerpo, `Cookie` y `Authorization` sin tocar, la `Idempotency-Key`, el webhook byte a byte con su firma, el `Set-Cookie` de auth, los `X-Forwarded-*` y las cabeceras de identidad, y el 413 |
| `config/env.test.js` | Los valores por defecto, los nombres de los frontales y la configuración que no vale |
| `config/policies.test.js` | La tabla contra las rutas de verdad de la API y de auth: la tienda, las opiniones, el carrito, los pedidos, las reservas, los pagos y el webhook |
| `middlewares/gateAuth.test.js` | El token en la puerta: cada fila de la tabla de arriba, mayúsculas y codificación, y auth caído |
| `middlewares/rateLimit.test.js` | El 429 con `Retry-After`, lo que no cuenta, lo que gasta cuota de la IA y HSTS solo en producción |
| `middlewares/requestId.test.js` | El id (nuevo, el del cliente o cambiado) y el registro sin query, cookies ni tokens |
| `proxy/frontends.test.js` | Cada nombre a su frontal, el 421, el live reload por WebSocket y las builds (caché, `index.html`, 404 y sin salir de la carpeta) |
| `proxy/serviceProxy.test.js` | El 502, el 504 (y el plazo de la IA), los errores del servicio tal cual y el SSE evento a evento |
| `routes/health.test.js` | `/gateway/health` y `/gateway/ready` con un servicio caído |
| `servers.test.js` | HTTPS, el aviso sin certificado y la redirección de `HTTP_PORT` (nunca a otro nombre) |

## Limitaciones conocidas

- **El certificado es de desarrollo**: en producción va uno de verdad (Let's Encrypt o el del proveedor).
- **Los límites viven en memoria**: con dos gateways, cada una lleva su cuenta.
- **Un solo destino por servicio**: no reparte carga entre varias instancias de la API.

<p align="right"><a href="#top">Volver arriba</a></p>
