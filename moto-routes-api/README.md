<a id="top"></a>

<img src="../docs/assets/banner-api.svg" alt="Routly API. API REST con Express 5, Mongoose y Zod." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20%2B-1b7a4e?style=flat-square&labelColor=0c2419&logo=nodedotjs&logoColor=c6f04d" alt="Node.js 20+">
  <img src="https://img.shields.io/badge/Express-5.2-1b7a4e?style=flat-square&labelColor=0c2419&logo=express&logoColor=c6f04d" alt="Express 5.2">
  <img src="https://img.shields.io/badge/Mongoose-9.10-1b7a4e?style=flat-square&labelColor=0c2419&logo=mongodb&logoColor=c6f04d" alt="Mongoose 9.10">
  <img src="https://img.shields.io/badge/Zod-4.6-1b7a4e?style=flat-square&labelColor=0c2419&logo=zod&logoColor=c6f04d" alt="Zod 4.6">
  <img src="https://img.shields.io/badge/OpenAPI-3-1b7a4e?style=flat-square&labelColor=0c2419&logo=swagger&logoColor=c6f04d" alt="OpenAPI 3">
</p>

API REST de Routly. Gestiona diez colecciones relacionadas entre sí: roles, usuarios, anfitriones, categorías, ubicaciones, rutas, experiencias, salidas, imágenes y motos (el garaje de cada usuario). Todas se crean, se consultan (también por slug), se editan, se activan o desactivan, se eliminan con borrado lógico y se restauran. Además, cada cliente con sesión tiene su [carrito](#el-carrito) (`/api/cart`), en otras dos colecciones: `carts` y `cart_items`, coherente con peticiones a la vez (transacciones y bloqueo) e idempotente al añadir (`idempotency_keys`).

Forma parte del monorepo de Routly. La visión general del proyecto está en el [README de la raíz](../README.md), el diseño campo a campo de la base de datos en [`DATABASE.md`](../DATABASE.md) y el panel que consume esta API en [`moto-routes-dashboard`](../moto-routes-dashboard/README.md).

## Contenido

- [Lenguaje y librerías](#lenguaje-y-librerías)
- [Instalación](#instalación) · [Configuración](#configuración) · [Ejecución](#ejecución) · [Seed](#seed) · [Fotos del seed](#fotos-del-seed)
- [Arquitectura](#arquitectura) · [Estructura del proyecto](#estructura-del-proyecto)
- [Colecciones y relaciones](#colecciones-y-relaciones) · [Endpoints](#endpoints) · [Consultas: filtros, búsqueda, orden y páginas](#consultas-filtros-búsqueda-orden-y-páginas) · [Índices](#índices) · [La parte pública](#la-parte-pública) · [El carrito](#el-carrito) · [Las plazas de los pedidos](#las-plazas-de-los-pedidos-internal)
- [Activo / inactivo frente a eliminado](#activo--inactivo-frente-a-eliminado) · [Soft delete y papelera](#soft-delete-y-papelera) · [Integridad referencial](#integridad-referencial)
- [Imágenes](#imágenes) · [SKU de las salidas](#sku-de-las-salidas)
- [Validación (Zod)](#validación-zod) · [Manejo de errores](#manejo-de-errores)
- [Autenticación y autorización](#autenticación-y-autorización) · [Seguridad (Helmet)](#seguridad-helmet) · [Producción con HTTPS](#producción-con-https) · [Logs (Morgan)](#logs-morgan)
- [Cómo añadir un recurso](#cómo-añadir-un-recurso)

## Lenguaje y librerías

JavaScript moderno sobre **Node.js**, con módulos ES (`"type": "module"` en `package.json`, así que se usa `import`/`export` en lugar de `require`). No hay paso de compilación: el código de `src/` es el que se ejecuta.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Express](https://expressjs.com) | 5.2 | Servidor HTTP y enrutado |
| [Mongoose](https://mongoosejs.com) | 9.10 | Modelos sobre MongoDB, relaciones con `ref` y `populate`, validación de segundo nivel, hooks y plugins |
| [Zod](https://zod.dev) | 4.6 | Validación y limpieza de `params`, `query` y `body` antes del controlador. También genera los esquemas de Swagger |
| [argon2](https://github.com/ranisalt/node-argon2) | 0.45 | Hash de las contraseñas con Argon2id (al crear o editar usuarios desde el panel) |
| [jose](https://github.com/panva/jose) | 6.2 | Verificación de los JWT RS256 con la clave pública del JWKS del servicio de auth |
| [Helmet](https://helmetjs.github.io) | 8.3 | Cabeceras de seguridad |
| [cors](https://github.com/expressjs/cors) | 2.8 | Orígenes y métodos permitidos |
| [Morgan](https://github.com/expressjs/morgan) | 1.12 | Logs HTTP en consola y en archivo |
| [swagger-jsdoc](https://github.com/Surnet/swagger-jsdoc) + [swagger-ui-express](https://github.com/scottie1984/swagger-ui-express) | 6.3 / 5.0 | Documentación OpenAPI en `/api/docs` |
| [dotenv](https://github.com/motdotla/dotenv) | 18.0 | Carga las variables de `.env` |
| [nodemon](https://nodemon.io) (desarrollo) | 3.1 | Reinicia el servidor al guardar |

Los tests usan el runner que trae Node (`node:test`), sin dependencias. Los de integración necesitan MongoDB en marcha (ver [Tests](#tests)).

## Instalación

Requisitos: **Node.js 20 o superior** (probado con 24.8) y **MongoDB** en marcha.

```bash
cd moto-routes-api
npm install
```

## Configuración

Copiar `.env.example` a `.env` y ajustar los valores:

```
NODE_ENV=development
PORT=3000
MONGODB_URI=mongodb://localhost:27017/moto_routes?replicaSet=rs0
CORS_ORIGIN=http://localhost:4200
AUTH_JWKS_URL=http://localhost:3002/auth/.well-known/jwks.json
# JWT_ISSUER=routly-auth
# JWT_AUDIENCE=routly
TRUST_PROXY=0
# COOKIE_SECURE=true
# UPLOADS_DIR=uploads
# INTERNAL_API_TOKEN=
# RESERVATION_GRACE_MINUTES=5
# PII_ENCRYPTION_KEY=
```

`MONGODB_URI` apunta a un MongoDB que tiene que ser un **replica set** (aunque sea de un solo nodo, `rs0`): el carrito hace cada cambio en una transacción, y MongoDB solo las tiene así. Si no lo es, la API no arranca y dice cómo arreglarlo ([cómo pasar MongoDB a replica set](../README.md#mongodb-como-replica-set)).

La API no firma tokens ni inicia sesiones: eso lo hace el servicio de auth (`moto-routes-auth`, puerto 3002). La API solo comprueba los tokens RS256 que firma auth, con la clave pública que este publica en su JWKS.

`AUTH_JWKS_URL` es la URL de ese JWKS. Fuera de producción, si no se define, `http://localhost:3002/auth/.well-known/jwks.json`; en producción es obligatoria. Solo admite `http` y `https`. La API la descarga la primera vez que llega un token y la guarda 10 minutos; si llega un token con un `kid` que no conoce (auth ha rotado la clave), la vuelve a pedir, como mucho cada 30 segundos.

`JWT_ISSUER` y `JWT_AUDIENCE` son el emisor y la audiencia que tiene que traer el token. Por defecto `routly-auth` y `routly`, los mismos que usa auth.

`CORS_ORIGIN` es la lista de orígenes (separados por comas) que pueden llamar a la API. CORS solo la usa con `NODE_ENV=production` (con credenciales, para la cookie de sesión): en desarrollo se acepta cualquier origen y, en producción, si no se define, no se acepta ninguno. La comprobación CSRF de la cookie la usa siempre, y fuera de producción acepta además cualquier `localhost`.

`TRUST_PROXY` es el número de proxies que hay delante de la API (Nginx, Caddy, el de un PaaS). Por defecto `0`, también en producción. Con uno delante, `1`: así Express ve la IP, el protocolo y el host del cliente (`X-Forwarded-*`), y no los del proxy. Ponerlo sin que haya proxy dejaría a cualquiera inventarse su IP. El límite de intentos del login está ahora en el servicio de auth, que tiene su propio `TRUST_PROXY`.

`COOKIE_SECURE` (`true` o `false`) dice cómo se llama la cookie de sesión que pone el servicio de auth: con `Secure`, `__Secure-routly_session`. Sin definir, `true` en producción y `false` fuera. Tiene que valer lo mismo que en auth. La API solo lee la cookie: no la pone ni la borra.

Un valor no válido en `AUTH_JWKS_URL`, `TRUST_PROXY` o `COOKIE_SECURE` para el servidor al arrancar, con el nombre de la variable en el error.

`INTERNAL_API_TOKEN` es el secreto compartido con el [servicio de pagos](../moto-routes-payment/README.md) (el mismo valor en los dos `.env`, 32 caracteres o más): con él monta `/internal`, por donde pagos aparta, confirma y suelta las plazas de sus pedidos. Sin él, `/internal` no existe y comprar responde 503 en pagos; el resto de la API funciona igual. `RESERVATION_GRACE_MINUTES` (de 1 a 60, por defecto 5) es el margen de la red de seguridad: una reserva sin confirmar se suelta a `expiresAt` + ese margen. `PII_ENCRYPTION_KEY` cifra el documento de identidad del perfil (AES-256-GCM); sin ella no se puede guardar un documento. Stripe ya no es cosa de la API: su clave va en el `.env` de pagos.

`NODE_ENV` puede ser `development` o `production` y cambia el comportamiento de Helmet y Morgan (ver abajo), y el valor por defecto de `COOKIE_SECURE`.

## Ejecución

```bash
# Desarrollo (nodemon reinicia el servidor al guardar un cambio)
npm run dev

# Producción
npm start

# Reiniciar la base de datos con datos de ejemplo
npm run seed

# Comprobar la integridad referencial (y repararla con -- --fix)
npm run check:integrity

# Tests
npm test
```

En desarrollo, `nodemon` vigila la carpeta `src/` y el archivo `.env`, y reinicia al cambiar un `.js` o un `.json`. Se configura en `nodemonConfig`, dentro de `package.json`. Para reiniciar a mano, escribe `rs` y pulsa Intro en esa terminal.

### Tests

`npm test` ejecuta los tests con `node:test`:

| Archivo | Qué prueba |
|---|---|
| `src/utils/sku.test.js` | Formato del SKU, fecha del alta en hora de Madrid y alfabeto sin caracteres ambiguos |
| `src/utils/passwd.test.js` | Hash Argon2id con los parámetros de OWASP, contraseña correcta e incorrecta, hash mal formado y `needsRehash` |
| `src/utils/jwt.test.js` | Verificación RS256 con el JWKS: token válido, sin token, caducado, firma alterada, otra clave, `kid` desconocido, algoritmo `none` y HS256, emisor y audiencia, y payload incompleto |
| `src/utils/jwt-unavailable.test.js` | Si el JWKS de auth no responde, 503 y no 401 |
| `src/config/auth.test.js` | `AUTH_JWKS_URL`, `JWT_ISSUER` y `JWT_AUDIENCE`: valores por defecto, obligatoria en producción y URLs no válidas |
| `src/utils/access.test.js` | Las funciones de ABAC sin base de datos: dueño, otro usuario, admin, cadena host → experiencia → salida e imágenes |
| `src/testing/auth-errors.test.js` | Formato exacto de los 401 y 403, `WWW-Authenticate`, `authorizeRoles` y `authorizeOwnership` |
| `src/testing/auth.test.js` | `authenticate` (sin token, otro formato, caducado, `jti` en la lista negra, desactivado, eliminado, `tokenVersion`, rol leído al momento aunque el token diga otro), cada fila de la matriz y ABAC con dos anfitriones |
| `src/testing/profile.test.js` | `/api/profile`, que el cambio de contraseña ya no está en la API (404), ciclo de vida del perfil y reglas de los admins |
| `src/testing/bike.test.js` | El garaje: alta y ficha, carnet calculado, límites, modificaciones, moto principal, 10 por usuario, ABAC, fotos, visibilidad, cascada con el usuario y la moto del guía (herencia, 409 si está en uso, cambio de anfitrión y `check:integrity`) |
| `src/testing/integrity.test.js` | Integridad referencial: carreras sin transacciones (0 huérfanos), cascadas que fallan, galería de un dueño eliminado, restaurar un host sin rol, rol inactivo, visibilidad pública y `check:integrity` |
| `src/config/cookies.test.js` | El nombre de la cookie: valores por defecto, producción, `COOKIE_SECURE`, el prefijo `__Secure-` y los valores que paran el arranque |
| `src/config/proxy.test.js` | `TRUST_PROXY`: por defecto, valores no válidos y la IP y el protocolo que ve Express con y sin proxy de confianza (una IP inventada no cuela) |
| `src/testing/https.test.js` | Como en producción detrás de un proxy HTTPS: solo cuenta la cookie `__Secure-`, el nombre sin prefijo no y la comprobación del `Origin` con `X-Forwarded-Proto` y `-Host` |
| `src/testing/list-query.test.js` | Los query params de los listados: `q` (también en plural y sin sesión), `status`, `sort`, `page` y `limit` con sus cabeceras (páginas sin repetir ni saltarse nada, el total de lo filtrado), los filtros de cada colección combinados, los rangos cruzados, los parámetros que no existen y, con `explain()`, que las consultas usan un índice y no recorren la colección |
| `src/testing/cookie.test.js` | La cookie de sesión que pone auth: la API la lee, prioridad de la cabecera, cookie mal formada, la API nunca manda `Set-Cookie`, GET públicos con una cookie caducada y la comprobación del `Origin` (CSRF) |
| `src/testing/docs.test.js` | Que cada operación de Swagger con candado pide token y las demás no, los mensajes documentados y que cada listado documenta justo los query params que acepta |
| `src/testing/public.test.js` | Lo que usa la tienda en `/api/experiences` y `/api/departures`: los filtros de experiencias por su ruta y por sus salidas, `priceFrom` y `nextDepartureAt`, sus órdenes, las fotos de categorías y ubicaciones, el anfitrión del detalle, `seatsLeft`, los índices con `explain()` y el número de consultas |
| `src/testing/shop.test.js` | La tienda (`/api/shop`): los carruseles (solo lo que tiene experiencias, con cuántas), el Shop en `{ data, pagination }` con sus filtros por slug, la búsqueda con el índice de texto y por relevancia, el orden por precio con un filtro por slug, un slug que no existe, los 400, la misma vista con sesión de admin, el detalle con su galería, las salidas reservables, una salida completa y el número de consultas |
| `src/testing/cart.test.js` | El carrito: los cinco endpoints sin sesión (401), el carrito vacío sin crearlo, añadir (el precio de la salida, sumar la misma salida, el tope de plazas), `NOT_ENOUGH_SEATS`, `DEPARTURE_NOT_AVAILABLE`, `DEPARTURE_NOT_FOUND` y `CART_FULL`, recalcular (precio nuevo, salida cancelada, llena o eliminada), `totals` y `totalItems` sin errores de coma flotante, la línea de otro usuario (404) y dos `POST` a la vez sin dos carritos. Peticiones a la vez: 11 `POST` de la misma salida (10 entran, la 11.ª pasa del tope), 25 salidas a la vez (20 líneas y 5 `CART_FULL`), `POST` y `PATCH` a la vez, una transacción que falla no deja nada y dos usuarios no se bloquean |
| `src/testing/idempotency.test.js` | La `Idempotency-Key` de `POST /api/cart/items`: la misma clave dos veces suma una vez y repite la respuesta (`Idempotent-Replayed`), sin clave o con claves distintas suma cada vez, la misma clave con otro body (422), la misma clave 5 veces a la vez (una sola suma), la de otro usuario es otra, una petición que falla suelta la clave, retomar una clave de una petición muerta (y 409 si sigue viva), una clave que no es un UUID (400) y los índices único y TTL |
| `src/testing/seats.test.js` | Las plazas apartadas: `seatsHeld` no se acepta en el body y cuenta como ocupada (`seatsLeft`, `isFull`, `?full=`, la capacidad), las escrituras condicionales `hold`, `book`, `release` y `bookLate` (20 pedidos a la vez a por 5 plazas, nunca negativos, nada apartado si la transacción falla) y los puntos de `check:integrity` |
| `src/testing/reservation.test.js` | `/internal/reservations`: `X-Internal-Token` y la configuración, apartar (idempotente por `orderId`, los errores del carrito, `OWN_EXPERIENCE`), confirmar y soltar (entero o unas plazas, repetido sin efecto, el pago tardío), la red de seguridad y `check:integrity` |
| `src/testing/contract.test.js` | Que el contrato `contracts/internal-reservations.json` es coherente y que la API responde ejemplo a ejemplo lo que dice (pagos pasa el mismo contrato en su lado) |
| `src/testing/holder.test.js` | `/internal/users/:userId/holder` contra `contracts/internal-holder.json`: sin token 401, un documento cifrado para otro usuario no se descifra y la validación |
| `src/testing/profile-document.test.js` | El perfil completo: nombre legal, nacionalidad, carné y preferencias; el documento validado, cifrado, solo con consentimiento y que solo sale `{ type, last4 }` |
| `src/testing/slug.test.js` | Slug con sufijo del `_id`, que sigue al nombre, el de las salidas al renombrar su experiencia (también las eliminadas) y que no se puede cambiar a mano |
| `src/testing/departure.test.js` | SKU inmutable y buscable en minúsculas, fechas ISO, salida en el futuro, plazas entre el mínimo y el máximo, dos salidas a la misma hora, estados y precio |
| `src/testing/soft-delete.test.js` | Eliminar conserva el estado, listados y papelera, restaurar como estaba, cascada de imágenes, dependientes, referencias eliminadas, duplicados en la papelera y roles base |
| `src/testing/validation.test.js` | Campos de más, `status` en el PATCH, vaciar con `null`, región vacía, límites, contraseña, idioma, `https`, etiqueta de rol, 413, respuestas iguales al GET y 404 frente a 400 |

Los tokens de los tests los firma `src/testing/tokens.js` con un par de claves RSA de prueba, así que no hace falta tener el servicio de auth en marcha. Los de `src/testing/` son de integración: levantan la API real (routers, services y modelos, con `createApp()` de `src/app.js`, desde `src/testing/app.js`) sobre una base de datos temporal `routly_test_*` que se borra al terminar. Necesitan **MongoDB en marcha como replica set** en `mongodb://localhost:27017/?replicaSet=rs0`, o en la URI de la variable `MONGODB_TEST_URI` (si no es un replica set, paran y lo dicen: el carrito usa transacciones). No tocan la base de datos de `MONGODB_URI`.

Con el servidor en marcha, la documentación interactiva está en `http://localhost:3000/api/docs` y la comprobación de estado en `http://localhost:3000/health`.

## Seed

`npm run seed` borra **todas** las colecciones y carga datos de ejemplo coherentes entre sí. Se puede ejecutar las veces que haga falta: siempre deja lo mismo.

| Colección | Datos |
|---|---|
| `roles` | `admin` (Administrador), `host` (Anfitrión) y `rider` (Motorista): los tres son roles base protegidos |
| `users` | Admin Routly (`admin@routly.dev`, admin), Lucía Ferrer (`lucia@routly.dev`, host), Pablo Ortega (`pablo@routly.dev`, host), Núria Vidal (`nuria@routly.dev`, host) y Marta Gil (`marta@routly.dev`, rider) |
| `profiles` | Uno por usuario. Lucía, Pablo, Núria y Marta con datos; el del admin, vacío |
| `bikes` | La BMW R 1250 GS de Lucía y la Honda Africa Twin de Pablo, cada una como moto del guía de su experiencia, con modificaciones y fotos; la CB500X de Pablo (privada) y la Yamaha MT-07 (A2) de Marta |
| `hosts` | Los perfiles de Lucía, Pablo y Núria |
| `categories` | Costa, Montaña, Puertos y Viñedos |
| `locations` | Barcelona, Huesca, Lleida, Logroño, Haro, Granada, Palma, Sóller, Panes y Potes, con coordenadas reales |
| `routes` | Siete rutas. "Ruta del Vino" queda inactiva y "Desfiladero de La Hermida y Potes" en la papelera |
| `experiences` | Doce, repartidas entre los tres anfitriones, las cuatro categorías y cuatro idiomas (`es`, `ca`, `en`, `fr`), para probar los filtros, los órdenes y las páginas del Shop. Entre ellas "Tramuntana al amanecer" (Lucía) y "Travesía de los Pirineos" (Pablo). "Sierra Nevada al atardecer" no tiene salidas |
| `departures` | Diecisiete salidas futuras, de 5 a 60 días desde el día en que se ejecuta y de 60 a 320 €. Dos están canceladas |
| `images` | Fotos reales (ver [Fotos del seed](#fotos-del-seed)) de las rutas, de las experiencias (cuatro cada una), de las categorías, de las ubicaciones, de los anfitriones (una de su zona: no se les pone cara) y de las motos (el modelo exacto). Los usuarios no tienen foto: la web y el panel enseñan su monograma. Las de la ruta de la papelera están eliminadas con ella |
| `seat_reservations` | Las plazas de un pedido pagado de Marta (`confirmed`): 5 en "Tramuntana al amanecer" y 6 en la salida de las calas de Mallorca, que queda completa, sumadas a `seatsBooked` como las deja un pago de verdad |

> [!WARNING]
> - El seed **borra físicamente** todas las colecciones. Es la única excepción al soft delete y solo debe usarse en desarrollo.
> - Todos los usuarios tienen la contraseña **`routly-dev-1234`**. Es solo para desarrollo.

Los datos se crean a través de los services, así que pasan por las mismas reglas que una petición a la API: hash de la contraseña, perfil de cada usuario, referencias, slug, SKU... El seed actúa como admin (`SYSTEM_ACTOR`, en `utils/access.js`).

Para probar los permisos: el admin puede con todo; Lucía, Pablo y Núria, cada uno con sus experiencias, y Marta, rider, solo con su perfil.

Los pedidos, pagos y entradas de ese pedido (y unos cuantos más: un reembolso parcial, uno entero, uno caducado y uno cancelado) son del servicio de pagos. Los carga `npm run seed` **en la raíz**, después de este, con `scripts/seed-payments.mjs`; este seed solo deja las plazas. El reembolso parcial devuelve una plaza de las calas, así que con los dos seeds esa salida tiene una libre.

## Fotos del seed

Las imágenes del seed son **fotos reales** de los sitios por donde pasa cada ruta y del modelo exacto de cada moto. No se suben al repositorio: se enlazan a la CDN de su fuente, que da la foto al ancho que se pida (la web monta el `srcset` con eso). Todas están en [`src/data/photos.js`](src/data/photos.js) con su autor, su página y su licencia:

- **Unsplash** ([licencia Unsplash](https://unsplash.com/license): uso libre, también comercial, sin atribución obligatoria; se da igual). URL: `https://images.unsplash.com/photo-…?w=<ancho>&q=75&fm=jpg&fit=crop&auto=format`. Nada de Unsplash+ (de pago).
- **Wikimedia Commons** (CC BY, CC BY-SA o dominio público: **atribución obligatoria**). URL: `https://commons.wikimedia.org/wiki/Special:FilePath/<archivo>?width=<ancho>`. Commons redondea el ancho a sus miniaturas y por encima de 1920 px sirve el original, así que no se piden más de 1920.

`photoUrl(id, ancho)` monta la URL. El seed guarda cada foto a 1600 px con el `alt` de `photos.js`, que describe lo que se ve. La primera de cada registro es la portada; las genéricas (que no enseñan el sitio de la ruta) **nunca** van de portada y su `alt` no nombra un sitio que no es. Los usuarios y anfitriones son ficticios: no se les pone la cara de nadie; el anfitrión lleva de portada una foto de su zona.

La web tiene una copia de los créditos (`moto-routes-web/src/app/core/photos/photo-credits.ts`) para la página `/creditos` y para poner el crédito debajo de cada foto; el panel, solo la de su inicio de sesión (`moto-routes-dashboard/src/app/core/photos/login-photo.ts`). **Si cambias `photos.js`, ejecuta `npm run photos:credits` en la raíz** para regenerarla.

<details>
<summary><b>Ver los créditos de las 43 fotos</b></summary>

| Id | Qué enseña | Autor | Fuente | Licencia |
|---|---|---|---|---|
| `tossa-playa` | Tossa de Mar desde el aire: la playa, las barcas y la muralla de la Vila Vella | Boris Hadjur | [Unsplash](https://unsplash.com/photos/q68b1iDY3RQ) | [Licencia Unsplash](https://unsplash.com/license) |
| `tossa-acantilado` | Calas y acantilados de Tossa de Mar | Ashwin Vaswani | [Unsplash](https://unsplash.com/photos/ZuvvZgsJDp8) | [Licencia Unsplash](https://unsplash.com/license) |
| `barcelona-mar-bella` | La playa de Nova Mar Bella, en Barcelona | Arol Viñolas | [Unsplash](https://unsplash.com/photos/KA0WMov_L1c) | [Licencia Unsplash](https://unsplash.com/license) |
| `barcelona-atardecer` | La costa de Barcelona al atardecer | Korney Violin | [Unsplash](https://unsplash.com/photos/luWGGh91TLE) | [Licencia Unsplash](https://unsplash.com/license) |
| `sa-calobra` | Las curvas de la carretera de Sa Calobra desde el aire, al atardecer | Leonard von Bibra | [Unsplash](https://unsplash.com/photos/XW9z9x3aoM8) | [Licencia Unsplash](https://unsplash.com/license) |
| `valldemossa-pueblo` | Valldemossa entre las montañas de la Tramuntana | Nick Andreas | [Unsplash](https://unsplash.com/photos/c5daUuAQOPY) | [Licencia Unsplash](https://unsplash.com/license) |
| `valldemossa-valle` | Valldemossa en su valle verde | Mirko Hirsch | [Unsplash](https://unsplash.com/photos/lT21A2lB7AQ) | [Licencia Unsplash](https://unsplash.com/license) |
| `valldemossa-calle` | Una calle empedrada de Valldemossa | Raymond Petrik | [Unsplash](https://unsplash.com/photos/p_j5aOGpWLU) | [Licencia Unsplash](https://unsplash.com/license) |
| `port-soller` | El Port de Sóller desde el aire | Dennis van den Worm | [Unsplash](https://unsplash.com/photos/4x9BFmS13p0) | [Licencia Unsplash](https://unsplash.com/license) |
| `mallorca-moto` | Un motorista en una carretera de Mallorca | Eugene Zhyvchik | [Unsplash](https://unsplash.com/photos/ZTbz71D9mR4) | [Licencia Unsplash](https://unsplash.com/license) |
| `palma-catedral` | La catedral de Palma, La Seu | Florian Elbers | [Unsplash](https://unsplash.com/photos/tnoqVXpppv4) | [Licencia Unsplash](https://unsplash.com/license) |
| `palma-catedral-2` | Otra vista de la catedral de Palma | Yves Alarie | [Unsplash](https://unsplash.com/photos/O0xdBP5yCqo) | [Licencia Unsplash](https://unsplash.com/license) |
| `pirineo-cumbres` | Cumbres nevadas del Pirineo entre nubes | Carles Rabada | [Unsplash](https://unsplash.com/photos/a6Yxov2QgSw) | [Licencia Unsplash](https://unsplash.com/license) |
| `pirineo-aneto` | Un cordal del Pirineo con el Aneto al fondo | Carles Rabada | [Unsplash](https://unsplash.com/photos/ofWglnUdJOc) | [Licencia Unsplash](https://unsplash.com/license) |
| `gavarnie` | El circo de Gavarnie, en el Pirineo francés | Sam Bark | [Unsplash](https://unsplash.com/photos/MO9Q2A3OE3s) | [Licencia Unsplash](https://unsplash.com/license) |
| `nuria-valle` | La Vall de Núria con niebla | Dominyka Guceviciute | [Unsplash](https://unsplash.com/photos/QVVKyJQOMIk) | [Licencia Unsplash](https://unsplash.com/license) |
| `nuria-nieve` | La Vall de Núria nevada | Lennie Ampaguey | [Unsplash](https://unsplash.com/photos/_SxFsaLAJmA) | [Licencia Unsplash](https://unsplash.com/license) |
| `carretera-guardarrail` | Una carretera de montaña con curvas y guardarraíl | Alex Caza | [Unsplash](https://unsplash.com/photos/aMdY_qeOrm4) | [Licencia Unsplash](https://unsplash.com/license) |
| `sierra-nevada-prado` | Prados de Sierra Nevada | Ashim D'Silva | [Unsplash](https://unsplash.com/photos/K9E7MKGAqFI) | [Licencia Unsplash](https://unsplash.com/license) |
| `sierra-nevada-siluetas` | Las siluetas de Sierra Nevada al atardecer | Bence Biczó | [Unsplash](https://unsplash.com/photos/dz13bWlcnfM) | [Licencia Unsplash](https://unsplash.com/license) |
| `alhambra` | La Alhambra de Granada con Sierra Nevada detrás | David Vives | [Unsplash](https://unsplash.com/photos/6hZmAOWuo88) | [Licencia Unsplash](https://unsplash.com/license) |
| `veleta` | La Virgen de las Nieves junto a la carretera, con el pico Veleta | [Jebulon](https://commons.wikimedia.org/wiki/User:Jebulon) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Virgen_de_la_Nieves_y_Veleta.JPG) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `rioja-bodega` | Una bodega en lo alto de un cerro entre viñedos | Mario La Pergola | [Unsplash](https://unsplash.com/photos/sVWA1zvMD3E) | [Licencia Unsplash](https://unsplash.com/license) |
| `rioja-vinedos-aire` | Viñedos de La Rioja desde el aire | Unai Cruz | [Unsplash](https://unsplash.com/photos/9AZfuuVVZhk) | [Licencia Unsplash](https://unsplash.com/license) |
| `logrono-puente` | Las torres de la concatedral de Logroño detrás del puente | Alba Calbetó | [Unsplash](https://unsplash.com/photos/ayQ2qCnTmN0) | [Licencia Unsplash](https://unsplash.com/license) |
| `logrono-calle` | Una calle de Logroño con los montes al fondo | Nick Reijrink | [Unsplash](https://unsplash.com/photos/IYjq-4ECd2U) | [Licencia Unsplash](https://unsplash.com/license) |
| `uvas` | Racimos de uva en la vendimia (genérica) | Nacho Domínguez Argenta | [Unsplash](https://unsplash.com/photos/iXrfu3i4eOM) | [Licencia Unsplash](https://unsplash.com/license) |
| `picos-europa` | Los Picos de Europa | Pau Casals | [Unsplash](https://unsplash.com/photos/CgFTVP6FQys) | [Licencia Unsplash](https://unsplash.com/license) |
| `moto-puerto-alpino` | Un motorista en un puerto de montaña (genérica) | Patrick Robert Doyle | [Unsplash](https://unsplash.com/photos/ePJFqZJN6dA) | [Licencia Unsplash](https://unsplash.com/license) |
| `moto-pareja` | Una pareja en moto por una carretera de montaña (genérica) | Yury Kirillov | [Unsplash](https://unsplash.com/photos/3L1tHL-7sS8) | [Licencia Unsplash](https://unsplash.com/license) |
| `curvas-montana` | Una carretera de curvas entre montañas (genérica) | Tobias Pfeifer | [Unsplash](https://unsplash.com/photos/P6XWhXZVcEU) | [Licencia Unsplash](https://unsplash.com/license) |
| `lleida-seu-vella` | La Seu Vella de Lleida | [Dora (500px)](https://500px.com/dora-) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Seu_Vella_Lleida_Catalunya_(110756149).jpeg) | [CC BY-SA 3.0](https://creativecommons.org/licenses/by-sa/3.0/) |
| `huesca` | Huesca con la sierra del Gratal detrás | [McBodes](https://web.archive.org/web/20161026164913/http://www.panoramio.com/user/6118176?with_photo_id=71132831) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Vista_de_Huesca_y_el_Gratal_desde_la_ermita_de_Nuestra_se%C3%B1ora_de_Salas._-_panoramio.jpg) | [CC BY 3.0](https://creativecommons.org/licenses/by/3.0/) |
| `haro` | Haro desde La Atalaya | [Zarateman](https://commons.wikimedia.org/wiki/User:Zarateman) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Haro_-_Vista_desde_La_Atalaya_1.jpg) | [CC0 (dominio público)](https://creativecommons.org/publicdomain/zero/1.0/) |
| `potes` | El casco histórico de Potes junto al río | Dbascones | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:PotesCentroHistoricoyRio.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `lanjaron` | Lanjarón, en la falda de Sierra Nevada | [Neil Thompson](https://www.flickr.com/people/39052554@N00) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Lanjar%C3%B3n_(26654465772).jpg) | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| `picos-carretera` | Una carretera entre los Picos de Europa | [karstensfotos](https://www.flickr.com/people/53804656@N02) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Northern_Spain_(20415829759).jpg) | [CC BY-SA 2.0](https://creativecommons.org/licenses/by-sa/2.0/) |
| `gs-1250` | Una BMW R 1250 GS en carretera | [Cjp24](https://commons.wikimedia.org/wiki/User:Cjp24) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:BMW_R_1250_GS_(1).jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `gs-1250-casco` | Una BMW R 1250 GS con top case y un casco | [Cjp24](https://commons.wikimedia.org/wiki/User:Cjp24) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:BMW_R_1250_GS_and_helmet.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `africa-twin` | Una Honda CRF1100L Africa Twin tricolor | [Mr.choppers](https://commons.wikimedia.org/wiki/User:Mr.choppers) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2022_Honda_CRF1100L_Africa_Twin_in_Pearl_Glare_White_Tricolor%2C_front_right.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `africa-twin-dct` | Una Honda CRF1100L Africa Twin DCT | [Chanokchon](https://commons.wikimedia.org/wiki/User:Chanokchon) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2025_Honda_CRF1100L_Africa_Twin_DCT.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `cb500x` | Una Honda CB500X | [Wikisympathisant](https://commons.wikimedia.org/wiki/User:Wikisympathisant) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:Honda_CB500X_2024-05-23.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |
| `mt-07` | Una Yamaha MT-07 negra | [PackMecEng](https://commons.wikimedia.org/wiki/User:PackMecEng) | [Wikimedia Commons](https://commons.wikimedia.org/wiki/File:2021_Black_Yamaha_MT-07.jpg) | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) |

</details>

### Cambiar una foto

1. Busca otra **del mismo sitio** en Unsplash (licencia Unsplash, no Unsplash+) o en Wikimedia Commons (CC BY, CC BY-SA o dominio público). Nada de Google Imágenes, webs de turismo ni bancos de pago.
2. Unsplash: la `base` es la cabecera `Location` de `https://unsplash.com/photos/<id>/download` (sin seguir la redirección) hasta antes del `?`. Si no redirige a `images.unsplash.com`, es Unsplash+: descártala. Wikimedia: el nombre del archivo, tal cual (`file`).
3. Cambia la entrada en `photos.js` (autor, página, licencia, sitio y un `alt` que describa la foto) o añade una nueva y ponla en el registro del seed (`images` de la ruta, `photos` de la experiencia o de la moto, `photo` de la categoría, la ubicación o el anfitrión).
4. `npm test` (el test de `photos.js` comprueba que todas tienen autor, página, licencia y alt), `npm run photos:credits` en la raíz y `npm run seed`.

## Arquitectura

Arquitectura por capas. Cada capa tiene una sola responsabilidad y solo llama a la inmediatamente inferior:

```mermaid
flowchart LR
    R["routes/<br/>endpoints y validate()"] --> C["controllers/<br/>HTTP: req → res"]
    C --> S["services/<br/>reglas de negocio"]
    S --> RE["repositories/<br/>consultas y populate"]
    RE --> M["models/<br/>esquema Mongoose"]
    M --> DB[("MongoDB")]
    classDef node fill:#0c2419,stroke:#c6f04d,color:#e8f3ec,stroke-width:2px
    classDef store fill:#1b7a4e,stroke:#0c2419,color:#ffffff
    class R,C,S,RE,M node
    class DB store
```

Cada colección tiene sus seis archivos, uno por capa. Por ejemplo, para `routes`:

| Capa | Archivo | Responsabilidad | Lo que no hace |
|---|---|---|---|
| Rutas | `routes/route.routes.js` | Asocia método y URL a un controlador, y aplica `validate()` con el esquema de Zod | Lógica |
| Controlador | `controllers/route.controller.js` | `async/await` sin `try/catch`: lee `req`, llama al service y responde con el código adecuado (200, 201, 204). Si algo falla, Express 5 pasa solo el error al `errorHandler` | Consultar la base de datos |
| Service | `services/route.service.js` | Reglas de negocio: 404 si no existe, 400 si una referencia no es válida, 409 si hay dependientes o un dato único está repetido. Gestiona las relaciones y la cascada de imágenes | Conocer `req` o `res` |
| Repositorio | `repositories/route.repository.js` | Consultas a Mongoose con `populate` de las relaciones. Devuelven objetos planos (`.lean()`). Los eliminados los excluye el plugin `softDelete` | Decidir errores HTTP |
| Modelo | `models/route.model.js` | Esquema, relaciones (`ref`), índices y plugins | |
| Esquema | `schemas/route.schema.js` | Validación de Zod de la petición | |

### Piezas compartidas

Lo que es igual en todas las colecciones no se repite: está en un solo sitio.

| Archivo | Qué hace |
|---|---|
| `models/status.js` | Los estados (`active`, `inactive`) y el estado con el que vuelve un documento al restaurarlo |
| `models/plugins/status.plugin.js` | Añade `status` e `isActive` y mantiene `isActive` derivado de `status` |
| `models/plugins/slug.plugin.js` | Añade `slug` (único) y lo regenera cuando cambia el campo del que sale |
| `models/plugins/softDelete.plugin.js` | Borrado lógico: `deletedAt`, filtro automático, `softDeleteById` y `restoreById` |
| `models/imageOwners.js` | Las colecciones que pueden tener imágenes (`IMAGE_OWNERS`) |
| `models/validators.js` | Enteros, mayores que 0 y precios con dos decimales en el modelo, igual que en Zod |
| `models/<recurso>.model.js` | Además del modelo, sus límites (`ROUTE_LIMITS`...) y listas cerradas (`ROUTE_DIFFICULTIES`, `EXPERIENCE_LANGUAGES`...), que importa su esquema de Zod |
| `schemas/common.schema.js` | Validación de `:id`, `:slug`, `/active` y `/restore`; `cannotChange()` y `clearable()` para los PATCH |
| `services/references.js` | Comprobaciones que comparten todos los services: documento que existe, con sus relaciones (`findExisting`, lo que devuelve un GET) o tal como está guardado (`findCurrent`, lo que usan las reglas antes de escribir), escritura que no devuelve `null` (`ensureWritten`), PATCH con algún campo (`assertHasChanges`), valores únicos (`assertNotTaken`), referencias, dependientes y documento restaurable |
| `services/image.service.js` | Además de las imágenes, la imagen principal (`coverImage`) y la cascada con la papelera |
| `utils/errors.js` | `notFound`, `conflict`, `badRequest` y `fieldError` (400 con `details` en un campo) |
| `utils/slugify.js` y `utils/sku.js` | Generación del slug y del SKU |
| `utils/dates.js` | Fecha en hora de Madrid, para el SKU y el slug de las salidas |
| `utils/update.js` | `toUpdate()`: convierte los `null` de un PATCH en `$unset` |
| `utils/objectId.js` | El formato de un ObjectId, para Zod y para los services |
| `docs/openapi.js` | Documentación de los endpoints de todas las colecciones |

### El recorrido de una petición

Ejemplo: `PATCH /api/routes/:id` con una categoría nueva.

```mermaid
sequenceDiagram
    participant Cliente
    participant MW as helmet · cors · morgan · json
    participant V as validate (Zod)
    participant C as Controller
    participant S as Service
    participant R as Repository
    participant DB as MongoDB
    Cliente->>MW: PATCH /api/routes/:id
    MW->>V: petición con body JSON
    V->>V: valida :id y body (campos de más: 400)
    V->>C: req.body limpio
    C->>S: update(id, data)
    S->>R: routeRepository.findPlainById(id)
    R->>DB: findOne({ _id, deletedAt: null })
    Note over S: findCurrent: si no existe, 404
    S->>R: categoryRepository.findById(categoryId)
    Note over S: assertReference: si no existe o está inactiva, 400
    S->>R: routeRepository.updateById(id, data)
    R->>DB: findOneAndUpdate
    Note over DB: el modelo recalcula slug e isActive
    S->>R: routeRepository.findById(id)
    R-->>S: ruta con category, startLocation y endLocation
    S-->>C: ruta + coverImage, igual que un GET
    C-->>Cliente: 200 + JSON
```

Si algo falla en cualquier punto (Zod, el service o Mongoose), el error llega a `errorHandler`, que responde con el formato común (ver [Manejo de errores](#manejo-de-errores)).

### Orden de los middlewares (`app.js`)

1. `helmet`: cabeceras de seguridad.
2. `cors`: orígenes permitidos y métodos `GET`, `POST` y `PATCH`.
3. `morgan`: logs.
4. `express.json({ limit: "50kb" })`: lee el body (más grande, 413).
5. `/internal` (solo si hay `INTERNAL_API_TOKEN`): las plazas de los pedidos para el servicio de pagos, con su `X-Internal-Token`. Ver [Las plazas de los pedidos](#las-plazas-de-los-pedidos-internal).
6. `GET /health`, `/api/docs`, `/api/profile` y los routers de las diez colecciones. Dentro de cada router, en cada ruta: `authenticate` y el rol (`adminOnly`, `hostOrAdmin`), después `validate()` y después el controlador. La propiedad la comprueba el service.
7. `notFoundHandler`: 404 para cualquier otra URL.
8. `errorHandler`: siempre el último.

La app la monta `createApp()` en `src/app.js` y la arranca `server.js`; los tests usan la misma `createApp()`. Antes de nada, `server.js` llama a `loadAuthConfig()`, que comprueba `AUTH_JWKS_URL`, `JWT_ISSUER` y `JWT_AUDIENCE`: si en producción falta la URL o alguna no es válida, el servidor no arranca. El JWKS no se descarga al arrancar sino con el primer token, así que la API arranca aunque auth aún no esté en marcha. El servidor solo empieza a escuchar cuando la conexión con MongoDB está lista. Si falla, el proceso termina con un error.

## Estructura del proyecto

<details>
<summary><b>Ver el árbol de carpetas comentado</b></summary>

```
src/
├── config/
│   ├── auth.js                    AUTH_JWKS_URL, emisor y audiencia; el JWKS remoto de auth
│   ├── db.js                      Conexión a MongoDB
│   ├── cookies.js                 COOKIE_SECURE: el nombre de la cookie de sesión
│   ├── cors.js                    Orígenes, métodos y cabeceras de la paginación
│   ├── cookies.js                 La cookie de sesión: su nombre y leerla (sessionCookieName, readCookie)
│   ├── helmet.js                  Cabeceras de seguridad
│   ├── morgan.js                  Logs en consola y en logs/
│   ├── proxy.js                   TRUST_PROXY: cuántos proxies hay delante
│   ├── internal.js                INTERNAL_API_TOKEN y RESERVATION_GRACE_MINUTES
│   ├── pii.js                     PII_ENCRYPTION_KEY: la clave del documento del perfil
│   └── swagger.js                 Definición OpenAPI
├── models/
│   ├── revokedToken.model.js      Lista negra del logout (la escribe auth; la API solo la lee)
│   ├── <recurso>.model.js         Uno por colección: role, user, profile, host, category,
│   │                              location, route, experience, departure, image, bike. Exporta sus límites
│   ├── cart.model.js              El carrito (carts) y CART_LIMITS; cartItem.model.js, sus líneas (cart_items)
│   ├── idempotencyKey.model.js    Las Idempotency-Key ya usadas (idempotency_keys, TTL 24 h)
│   ├── seatReservation.model.js   Las plazas de cada pedido del servicio de pagos (seat_reservations)
│   ├── imageOwners.js             Colecciones que pueden tener imágenes
│   ├── status.js                  Estados comunes
│   ├── textIndex.js               Opciones del índice de texto de cada colección (?q=)
│   ├── validators.js              Validadores propios de Mongoose
│   └── plugins/
│       ├── softDelete.plugin.js   Borrado lógico reutilizable, con el índice de los listados
│       ├── status.plugin.js       status e isActive
│       └── slug.plugin.js         slug único
├── schemas/
│   ├── <recurso>.schema.js        Esquemas de Zod de cada colección (body y los query params de su
│   │                              listado) y shop.schema.js
│   │                              (los query params de la tienda)
│   └── common.schema.js           Piezas comunes (:id, :slug, cannotChange, clearable...)
├── repositories/<recurso>.repository.js
├── services/
│   ├── visibility.js              Qué se ve en público (lo que cuelga de un padre inactivo, no)
│   ├── integrity.service.js       La comprobación de npm run check:integrity
│   ├── <recurso>.service.js       También profile.service.js (solo lo usa user.service.js) y
│   │                              shop.service.js (la tienda: usa los de cada colección) y
│   │                              cart.service.js (el carrito: stock, recálculo y totales),
│   │                              reservation.service.js (las plazas de /internal y la red de
│   │                              seguridad) y holder.service.js (el titular "Soy yo")
│   └── references.js              Comprobaciones entre colecciones, doble comprobación y cascadas
├── controllers/<recurso>.controller.js   Más profile, shop y cart (review.controller atiende también las opiniones de /api/shop)
├── routes/<recurso>.routes.js           Más profile (/api/profile), shop (/api/shop), cart (/api/cart),
│                                        e internal (/internal, solo para pagos)
├── middlewares/
│   ├── authenticate.js            JWT RS256 → req.user (401, o 503 si auth no responde)
│   ├── authorize.js               Roles (authorizeRoles, isAdmin) y propiedad (authorizeOwnership)
│   ├── validate.js                Aplica los esquemas de Zod (params, query y body)
│   ├── idempotency.js             La cabecera Idempotency-Key de POST /api/cart/items
│   ├── internalAuth.js            X-Internal-Token de /internal, en tiempo constante
│   └── errorHandler.js            404 y formato común de errores (y suelta la Idempotency-Key si falla)
├── docs/openapi.js                Documentación de todos los endpoints
├── utils/
│   ├── errors.js                  notFound, conflict, badRequest, fieldError, unauthorized, forbidden
│   ├── listQuery.js               Query params de los listados: filtro, orden y página (defineListQuery)
│   ├── jwt.js                     createToken y verifyToken
│   ├── transaction.js             withTransaction: una transacción de MongoDB (el carrito y las plazas)
│   ├── money.js                   Euros ↔ céntimos (toCents, toEuros)
│   ├── passwd.js                  Hash de contraseñas con Argon2id
│   ├── access.js                  Reglas de ABAC (funciones puras)
│   ├── *.test.js                  Tests unitarios de sku, jwt, passwd y access
│   ├── slugify.js                 Generación del slug
│   ├── sku.js                     Generación del SKU
│   ├── dates.js                   Fecha en hora de Madrid
│   ├── update.js                  null de un PATCH → $unset
│   └── objectId.js                Formato de un ObjectId
├── testing/
│   ├── app.js                     startApi(): createApp() sobre una base de datos temporal, para los tests
│   └── *.test.js                  Tests de integración
├── data/
│   └── photos.js                  Las fotos del seed: URL de la CDN, autor, licencia y alt (photoUrl)
├── seed.js                        Datos de ejemplo
├── check-integrity.js             Comprueba (y repara) la integridad referencial
├── app.js                         createApp(): middlewares, routers y errorHandler
└── server.js                      Punto de entrada: conecta con MongoDB y escucha
```

Hay además un [`postman.md`](postman.md) con ejemplos de las peticiones para probarlas en Postman.

</details>

## Colecciones y relaciones

```mermaid
erDiagram
    roles ||--o{ users : "roleId"
    users ||--|| profiles : "userId"
    users ||--o{ bikes : "userId"
    bikes |o--o{ experiences : "guideBikeId"
    users ||--o| hosts : "userId"
    hosts ||--o{ experiences : "hostId"
    categories ||--o{ routes : "categoryId"
    locations ||--o{ routes : "startLocationId / endLocationId"
    routes ||--o{ experiences : "routeId"
    experiences ||--o{ departures : "experienceId"
    routes ||--o{ images : "ownerType + ownerId"
    users ||--o{ images : "ownerType + ownerId"
    hosts ||--o{ images : "ownerType + ownerId"
    bikes ||--o{ images : "ownerType + ownerId"
    users ||--o| carts : "userId"
    carts ||--o{ cart_items : "cartId"
    departures ||--o{ cart_items : "departureId"
    users ||--o{ idempotency_keys : "userId"
    users ||--o{ seat_reservations : "userId"
    departures ||--o{ seat_reservations : "lines.departureId"
```

| Colección | Campos propios | Relaciones (`ref`) | Al leer trae (`populate`) |
|---|---|---|---|
| `roles` | `name` (clave: `admin`, `host`, `rider`), `label`, `description`, `isSystem` | | |
| `users` | `name`, `email`, `passwordHash` y `tokenVersion` (ocultos) | `roleId` → `roles` | `role`, `profile`, `coverImage` |
| `profiles` | `bio`, `phone`, `city`, `birthDate`, `experienceLevel`, `emergencyContact` | `userId` → `users` (uno por usuario), `updatedBy` → `users` | (se lee dentro del usuario) |
| `revokedtokens` | `jti`, `expiresAt` (índice TTL: se borra sola al caducar el token) | `userId` → `users` | (interna: la lista negra del logout) |
| `hosts` | `name`, `biography` | `userId` → `users` (uno por usuario) | `user`, `coverImage` |
| `categories` | `name`, `description` | | |
| `locations` | `city`, `region`, `country`, `latitude`, `longitude` | | |
| `routes` | `title`, `description`, `difficulty`, `distance`, `duration` | `categoryId` → `categories`, `startLocationId` y `endLocationId` → `locations` | `category`, `startLocation`, `endLocation`, `coverImage` |
| `experiences` | `title`, `description`, `meetingPoint`, `language`, `duration`, `minParticipants`, `maxParticipants` | `hostId` → `hosts`, `routeId` → `routes`, `guideBikeId` → `bikes` (opcional) | `host`, `route`, `guideBike` |
| `departures` | `startAt`, `endAt`, `capacity`, `price`, `state`, `sku`, `seatsBooked` (pagadas) y `seatsHeld` (apartadas por pedidos sin pagar), que solo cambia la API | `experienceId` → `experiences`, `guideBikeId` → `bikes` (opcional) | `experience`, `guideBike` (la suya o la de su experiencia) |
| `images` | `url`, `alt`, `position`, `isCover` | `ownerType` + `ownerId` → cualquiera de `IMAGE_OWNERS` | |
| `bikes` | `brand`, `model`, `version`, `type`, `year`, `cc`, `hp`, `torque`, `weight`, `seatHeight`, `km`, `color`, `nickname`, `license` (calculado), `modifications`, `isPrimary`, `isPublic` | `userId` → `users` (el garaje de cada usuario) | `user`, `coverImage` |
| `carts` | `status` (`active` u `ordered`), `totalItems`, `total`, `currency` | `userId` → `users` (un carrito activo por usuario) | (se lee con sus líneas, en `/api/cart`) |
| `cart_items` | `quantity` (plazas), `price` (euros por persona, copiado de la salida) | `cartId` → `carts`, `departureId` → `departures` (la variante), `experienceId` → `experiences` | `departure`, `experience` |
| `seat_reservations` | `orderId` (el pedido del servicio de pagos, único), `state` (`held`, `confirmed`, `partially_released`, `released`), `lines` (la foto de cada salida: plazas, precio en céntimos, título, SKU, fechas, `hostUserId` y `releasedSeats`), `totalCents`, `totalItems`, `expiresAt`, `confirmedAt`, `releasedAt`, `releaseReason`, `releases` (los reembolsos parciales ya aplicados) | `userId` → `users`, `lines.departureId` → `departures`, `lines.experienceId` → `experiences` | (interna: solo `/internal/reservations`) |
| `idempotency_keys` | `key` (la cabecera `Idempotency-Key`), `method`, `path`, `requestHash`, `state` (`processing` o `completed`), `lockedUntil`, `responseStatus`, `responseBody`, `expiresAt` (índice TTL: se borra sola a las 24 h) | `userId` → `users` (única por usuario y clave) | (interna: ver [Peticiones a la vez e idempotencia](#peticiones-a-la-vez-e-idempotencia)) |

Además, **todas** (menos `profiles`, que sigue a su usuario, y las dos del carrito, `idempotency_keys` y `seat_reservations`, que solo tienen `_id`, `createdAt` y `updatedAt`) tienen `_id`, `slug` (menos `images`), `status`, `isActive`, `deletedAt`, `createdAt` y `updatedAt`, que gestiona el servidor: si el cliente los envía, la API responde 400 (`<campo> is not allowed` o `<campo> cannot be changed`).

Los pedidos, sus líneas, los pagos, las entradas y los avisos de Stripe (`orders`, `order_items`, `payments`, `tickets`, `stripe_events`...) ya no son de la API: son del [servicio de pagos](../moto-routes-payment/README.md), y la API solo guarda las plazas que ocupa cada pedido (`seat_reservations`). Cada colección tiene un solo dueño ([ADR 0001](../docs/adr/0001-servicio-de-pagos.md)).

El detalle de cada campo (tipos, límites, valores por defecto, índices y reglas) está en [`DATABASE.md`](../DATABASE.md).

### Reglas entre colecciones

MongoDB no tiene claves foráneas, así que las relaciones las vigilan los services:

1. **Referencias al guardar.** Al crear, o al editar una referencia, el documento al que apunta tiene que existir, no estar eliminado y estar activo. Si no, 400 con `details` en ese campo, por ejemplo `categoryId must reference an active category`. Excepción: el dueño de una imagen puede estar inactivo.
2. **Desactivar no escribe en cascada.** Una categoría inactiva no desactiva sus rutas: impide usarla en rutas nuevas y, en los `GET` públicos, deja de verse ella y sus rutas (ver [Integridad referencial](#integridad-referencial)).
3. **No se elimina nada con dependientes no eliminados** (409):

| Para eliminar... | No puede tener... | Mensaje |
|---|---|---|
| un rol | usuarios | `Cannot delete a role that has users` |
| un usuario | perfil de anfitrión | `Cannot delete a user that has a host profile` |
| un anfitrión | experiencias | `Cannot delete a host that has experiences` |
| una categoría | rutas | `Cannot delete a category that has routes` |
| una ubicación | rutas (como origen o destino) | `Cannot delete a location that is used by routes` |
| una ruta | experiencias | `Cannot delete a route that has experiences` |
| una experiencia | salidas | `Cannot delete an experience that has departures` |
| una salida | reservas activas (`pending_payment` o `confirmed`); tampoco se desactiva | `DEPARTURE_HAS_BOOKINGS` |

4. **Restaurar comprueba las referencias.** Si una ruta se restaura y su categoría está en la papelera: 409 `Cannot restore: categoryId references a deleted category`. Un anfitrión, además, solo se restaura si su usuario sigue teniendo el rol `host`: 409 `Cannot restore: userId references a user without the host role`.

### Integridad referencial

MongoDB no tiene claves foráneas ni borrado en cascada: un `ref` de Mongoose solo sirve para el `populate`, y la base de datos acepta un `ObjectId` que no apunta a nada. La integridad la mantienen los services, con las piezas de `services/references.js`, y se puede verificar desde fuera con `npm run check:integrity`.

| Relación | Al crear o editar | Al eliminar el padre | Al restaurar el hijo |
|---|---|---|---|
| `users.roleId` → `roles` | rol activo | 409 si tiene usuarios | el rol tiene que existir |
| `profiles.userId` → `users` (1:1) | nace con el usuario | **cascada** | **cascada** |
| `hosts.userId` → `users` (1:1) | usuario activo con rol `host` | 409 si tiene host | el usuario tiene que existir **y tener el rol `host`** |
| `routes.categoryId` → `categories` | activa | 409 si tiene rutas | tiene que existir |
| `routes.startLocationId` / `endLocationId` → `locations` | activas | 409 si las usan rutas | tienen que existir |
| `experiences.hostId` → `hosts` | activo y propio (ABAC) | 409 si tiene experiencias | tiene que existir |
| `experiences.routeId` → `routes` | activa | 409 si tiene experiencias | tiene que existir |
| `departures.experienceId` → `experiences` | activa; no se puede cambiar | 409 si tiene salidas | tiene que existir |
| `images.ownerType` + `ownerId` → 7 colecciones | el dueño existe; no se puede cambiar | **cascada** | el dueño tiene que existir |
| `bikes.userId` → `users` (1:N) | usuario activo; no se puede cambiar | **cascada** (con sus fotos) | el usuario tiene que existir |
| `experiences.guideBikeId` / `departures.guideBikeId` → `bikes` (opcional) | moto activa, pública y del usuario del anfitrión | 409 si guía una experiencia activa o una salida futura | la moto tiene que existir |
| `revokedtokens.userId` → `users` | la crea el logout | se borra sola (TTL) | — |
| `idempotency_keys.userId` → `users` | la crea `POST /api/cart/items` con `Idempotency-Key` | se borra sola (TTL) | — |
| `carts.userId` → `users` | el del token; uno activo por usuario | se queda (no se ve sin sesión) | — |
| `cart_items.cartId` → `carts` y `departureId` → `departures` | salida que existe y se puede reservar | salida eliminada: la línea sigue, como no disponible | — |

Todos los campos de referencia tienen índice.

**1. El catálogo, sin transacciones: doble comprobación.** MongoDB ya es un replica set y el **carrito** hace cada cambio en una transacción (ver [Peticiones a la vez e idempotencia](#peticiones-a-la-vez-e-idempotencia)). El catálogo sigue sin ellas, así que entre comprobar una referencia y escribir puede colarse otra petición: crear una ruta mientras se elimina su categoría. Cada lado escribe y después **vuelve a comprobar**:
- `confirmReferences`: después de crear, editar o restaurar, las referencias recién escritas siguen vivas. Si no, deshace la escritura (borra el alta, devuelve la referencia anterior o devuelve el documento a la papelera) y responde el mismo 400 de siempre.
- `softDeleteWithCascades`: después de eliminar, el padre sigue sin dependientes vivos. Si se ha creado uno entretanto, se restaura todo y responde 409.

En el peor caso fallan las dos peticiones, pero nunca queda una referencia huérfana. Lo prueba `integrity.test.js` con 30 carreras seguidas.

**2. Cascadas que no se quedan a medias.** `softDeleteWithCascades` aplica primero las cascadas (imágenes y perfil) y después marca al dueño, todos con el mismo `deletedAt`. Si algo falla, deshace las cascadas: el dueño sigue vivo con todo lo suyo. Al restaurar, solo vuelven las imágenes que se eliminaron con él (mismo `deletedAt`), no las que se habían eliminado antes a mano.

**3. En público solo se ve lo activo, con toda su cadena activa.** Desactivar no escribe nada en cascada, pero los `GET` públicos (sin token, o con un token que no es de admin) ocultan lo inactivo **y lo que depende de algo inactivo**. El admin lo sigue viendo todo. Al reactivar, todo vuelve tal cual. La regla está en `services/visibility.js`:

| Se oculta… | si está inactivo… |
|---|---|
| una categoría o una ubicación | ella misma |
| una ruta | ella, su categoría o alguna de sus ubicaciones |
| un anfitrión | él o su usuario |
| una experiencia | ella, su anfitrión (o el usuario de este), su ruta o los padres de esta |
| una salida | ella, su experiencia o cualquiera de los de arriba |
| una moto | ella, si es privada o si su usuario está inactivo |
| una imagen | ella o su dueño (o si su dueño está oculto por lo anterior) |

En un listado no aparece; por id, slug o SKU responde 404. Las escrituras no cambian: un host sigue pudiendo editar su experiencia aunque no se vea en público.

Tampoco salen en público los datos privados: de un anfitrión, `user` trae solo `_id` y `name`. Su `email` únicamente lo ve el admin.

**4. La galería de un dueño eliminado** (`GET /api/images?ownerType&ownerId`) responde 404 (`Category not found`). En público, también la de un dueño oculto; el admin la sigue viendo.

**5. Comprobación desde fuera: `npm run check:integrity`.** Revisa toda la base de datos por si algo se escribió sin pasar por los services (un script, una edición a mano, un proceso cortado):
- documentos activos que apuntan a un padre inexistente o eliminado;
- imágenes vivas de un dueño eliminado;
- usuarios sin perfil, perfiles sin usuario o con un `deletedAt` distinto del de su usuario;
- anfitriones cuyo usuario ya no tiene el rol `host`;
- líneas del carrito cuyo carrito o cuya salida ya no existen (con `--fix` se borran: el carrito no tiene papelera);
- salidas cuyas `seatsBooked` y `seatsHeld` no cuadran con sus reservas `confirmed` y `pending_payment` (con `--fix` se recalculan);
- pedidos cuyo pago o reservas están en un estado que no le corresponde (un pedido pagado con una reserva sin confirmar, por ejemplo): solo se informa, lo decide una persona.

Sale con código 1 si encuentra algo, así que sirve en un CI. Con `-- --fix` repara lo que se puede reparar solo, **sin borrar nada físicamente**: desactiva al hijo, manda la imagen a la papelera con su dueño o alinea el perfil con su usuario. El anfitrión sin rol `host` lo tiene que decidir una persona: solo se informa.

```bash
npm run check:integrity
npm run check:integrity -- --fix
```

Reglas propias de cada colección:

- Los roles base (`isSystem`) no se pueden desactivar, eliminar ni renombrar. La etiqueta (`label`) de un rol es única sin distinguir mayúsculas ni tildes.
- Un usuario sin `roleId` es `rider`. El correo es único, también entre los eliminados.
- Solo un usuario con el rol `host` puede tener perfil de anfitrión, y no se le puede quitar ese rol mientras lo tenga.
- Los nombres de categoría y los lugares (ciudad, región y país) son únicos sin distinguir mayúsculas ni tildes. La `ñ` cuenta como letra propia, como en español.
- Una experiencia no puede tener `minParticipants` mayor que `maxParticipants`, ni bajar el máximo por debajo de las plazas de una salida ni subir el mínimo por encima.
- Si cambia el título de una experiencia, se rehacen los slugs de todas sus salidas (también las de la papelera).
- Una salida empieza en el futuro (al crearla y al cambiar su fecha), termina después de empezar, tiene sus plazas entre el mínimo y el máximo de su experiencia y no coincide en hora con otra salida de la misma experiencia.
- `completed` solo se puede marcar cuando la salida ya ha terminado, y una salida `cancelled` no se reabre.

## Endpoints

Las diez colecciones exponen los mismos endpoints. `<colección>` es `roles`, `users`, `hosts`, `categories`, `locations`, `routes`, `experiences`, `departures`, `images` o `bikes`.

| Método | Ruta | Descripción | Éxito |
|--------|------|-------------|-------|
| GET | `/api/<colección>` | Listado (sin eliminados), con [query params](#consultas-filtros-búsqueda-orden-y-páginas) | 200 |
| GET | `/api/<colección>/actives` | Solo activos (lo mismo que `?status=active`) | 200 |
| GET | `/api/<colección>/inactives` | Solo inactivos (no eliminados) | 200 |
| GET | `/api/<colección>/deleted` | Papelera | 200 |
| GET | `/api/<colección>/slug/:slug` | Por slug (todas menos `images`) | 200 |
| GET | `/api/<colección>/:id` | Por ID | 200 |
| POST | `/api/<colección>` | Crear | 201 |
| PATCH | `/api/<colección>/:id` | Editar parcialmente | 200 |
| PATCH | `/api/<colección>/:id/active` | Activar o desactivar | 200 |
| PATCH | `/api/<colección>/:id/delete` | Eliminar (soft delete) | 204 |
| PATCH | `/api/<colección>/:id/restore` | Restaurar | 200 |

Además:

| Método | Ruta | Descripción | Éxito |
|--------|------|-------------|-------|
| GET | `/health` | Health check | 200 |
| GET | `/api/docs` | Documentación Swagger | 200 |
| GET | `/api/images?ownerType=route&ownerId=<id>` | Imágenes de un dueño, por posición | 200 |
| GET | `/api/departures/sku/:sku` | Una salida por su SKU (también en minúsculas) | 200 |
| GET | `/api/shop/...` | La tienda pública: los carruseles del Home, el Shop y el detalle ([la parte pública](#la-parte-pública)) | 200 |

El registro, el login, el logout, la renovación de la sesión y el cambio de contraseña están en el servicio de auth (`/auth/*`, puerto 3002; ver su README). Perfil (quién puede usar cada endpoint: [matriz de permisos](#roles-y-matriz-de-permisos)):

| Método | Ruta | Descripción | Éxito |
|--------|------|-------------|-------|
| GET | `/api/profile/me` | Mi usuario con mi perfil | 200 |
| GET | `/api/profile/me/bikes` | Mi garaje: todas mis motos, también las privadas e inactivas | 200 |
| PATCH | `/api/profile/me` | Editar `name`, `email` y `profile` | 200 |
| GET | `/api/profile/:userId` | Usuario con su perfil (el propio usuario o el admin) | 200 |
| PATCH | `/api/profile/:userId` | Editar un usuario y su perfil (el propio usuario o el admin) | 200 |

Carrito (siempre con sesión, y siempre el de quien la tiene; ver [El carrito](#el-carrito)):

| Método | Ruta | Descripción | Éxito |
|--------|------|-------------|-------|
| GET | `/api/cart` | Mi carrito, recalculado. Si no tengo, uno vacío (sin crearlo) | 200 |
| POST | `/api/cart/items` | Añadir plazas de una salida: `{ departureId, quantity }` (sin `quantity`, una) | 201 |
| PATCH | `/api/cart/items/:itemId` | Cambiar las plazas de una línea: `{ quantity }` | 200 |
| DELETE | `/api/cart/items/:itemId` | Quitar una línea | 200 |
| DELETE | `/api/cart` | Vaciar el carrito | 200 |

Las plazas de los pedidos, solo para el servicio de pagos por la red interna (la gateway no reparte `/internal`; ver [Las plazas de los pedidos](#las-plazas-de-los-pedidos-internal)). Los pedidos, los pagos y las entradas están en el [servicio de pagos](../moto-routes-payment/README.md#endpoints). Responden `{ data }`:

| Método | Ruta | Quién | Descripción | Éxito |
|--------|------|-------|-------------|-------|
| POST | `/internal/reservations` | pagos (`X-Internal-Token`) | Aparta las plazas del carrito para un pedido: `{ orderId, userId, expectedTotal, expiresAt }`. Idempotente por `orderId` | 201 |
| POST | `/internal/reservations/:orderId/confirm` | pagos | El pedido se ha pagado: de apartadas a vendidas (`{ late: true }` si pagó tarde y aún caben) | 200 |
| POST | `/internal/reservations/:orderId/release` | pagos | Devuelve las plazas: todas (caducado, cancelado, reembolso entero) o unas (`lines` y `releaseId`, reembolso de entradas) | 200 |
| GET | `/internal/users/:userId/holder` | pagos | El titular "Soy yo" con su documento, para el checkout ([contrato](../contracts/internal-holder.json)) | 200 |

El `PATCH /:id` no acepta `status`: activar y desactivar solo se hace con `PATCH /:id/active`. Eliminar no es un estado: lo marca `deletedAt`.

## Consultas: filtros, búsqueda, orden y páginas

`GET /api/<colección>` admite query params. Todos son opcionales y se combinan; sin ninguno, el listado responde como siempre: todo, en su orden de siempre. Los define `utils/listQuery.js` y cada colección declara los suyos en su esquema (`<recurso>ListQuery`), así que llegan validados por Zod y con su tipo, igual que un body.

```
GET /api/routes?q=pirineo&difficulty=hard&distanceMin=100&sort=-distance&page=1&limit=10
```

**Comunes a todas las colecciones:**

| Parámetro | Ejemplo | Qué hace |
|---|---|---|
| `q` | `?q=pirineo` | Busca palabras en los campos de texto, con el [índice de texto](#índices) en español: "puerto" encuentra "Puertos". Palabras enteras, no trozos |
| `status` | `?status=inactive` | Activos o inactivos. Sin sesión de admin solo se ven los activos, aunque se pidan los otros |
| `sort` | `?sort=-distance,title` | Campos separados por comas; un `-` delante es descendente. Solo los que declara cada colección |
| `page` | `?page=2` | Página, desde 1. Sin `page` se devuelve todo |
| `limit` | `?limit=10` | Tamaño de la página, de 1 a 100 (20 por defecto). Con `limit` y sin `page`, la primera |

**Los filtros de cada colección:**

| Colección | Filtros | Se puede ordenar por |
|---|---|---|
| `routes` | `difficulty`, `categoryId`, `locationId` (de origen o de destino), `distanceMin`/`distanceMax`, `durationMin`/`durationMax` | `title`, `distance`, `duration`, `difficulty` (por su nivel: fácil, media, difícil) |
| `experiences` | `hostId`, `routeId`, `language`; por su ruta `categoryId`, `locationId`, `difficulty`; por sus salidas reservables `priceMin`/`priceMax`, `from`/`to`, `hasDepartures=true` ([la parte pública](#la-parte-pública)) | `title`, `duration`, `maxParticipants`, `priceFrom`, `nextDepartureAt` |
| `departures` | `experienceId`, `state`, `from`/`to` (fecha de inicio, ISO 8601), `priceMin`/`priceMax`, `full` (`true`, las completas; `false`, las que tienen plazas) | `startAt`, `price`, `capacity` |
| `users` | `roleId` | `name`, `email` |
| `hosts` | `userId` | `name` |
| `bikes` | `userId`, `type`, `license`, `ccMin`/`ccMax` | `brand`, `model`, `year`, `cc`, `hp` |
| `locations` | `country` (entero, sin distinguir mayúsculas) | `city`, `country` |
| `images` | `ownerType` (solo, las de ese tipo de dueño; con `ownerId`, la galería de uno), `isCover` | `position` |
| `roles` | `isSystem` | `name`, `label` |
| `categories` | (solo los comunes) | `name` |

Todas se pueden ordenar además por `createdAt` y `updatedAt`. `q` busca en el título y la descripción (rutas, experiencias), el nombre (categorías, roles, usuarios, anfitriones, también el email o la biografía), la ciudad, la región y el país (ubicaciones), la marca, el modelo y el apodo (motos), el SKU (salidas) y el texto alternativo (imágenes).

**La respuesta sigue siendo un array.** Con `page`, el total va en las cabeceras, así ningún cliente que ya lea la lista se rompe:

| Cabecera | Ejemplo | Qué es |
|---|---|---|
| `X-Total-Count` | `37` | Cuántos hay en total con esos filtros |
| `X-Page` | `2` | La página devuelta |
| `X-Limit` | `10` | El tamaño de la página |

CORS las expone (`exposedHeaders`), para que un panel en otro origen también las lea. Con un orden pedido, el `_id` desempata: una página nunca repite ni se salta un documento.

**Errores (400, con el formato de siempre):**

- un parámetro que no existe: `color is not allowed`, igual que un campo de más en el body;
- un valor no válido: `difficulty must be one of: easy, medium, hard`, `page must be greater than or equal to 1`...;
- un campo de orden que no vale: `sort must be a comma-separated list of: title, distance...`;
- un rango cruzado: `distanceMax must be greater than or equal to distanceMin`.

`/actives` e `/inactives` siguen existiendo y hacen la misma consulta que `?status=active` y `?status=inactive`. En Swagger, cada listado documenta sus parámetros con su tipo y sus valores, sacados del mismo esquema de Zod (`docs.test.js` comprueba que coinciden).

## Índices

Cada consulta frecuente tiene su índice, así MongoDB no recorre la colección entera. `list-query.test.js` lo comprueba con `explain()`: el plan tiene que usar un índice (`IXSCAN` o `TEXT_MATCH`) y nunca recorrer la colección (`COLLSCAN`).

| Índice | Dónde | Para qué |
|---|---|---|
| `{ deletedAt, isActive, createdAt: -1 }` | Todas las colecciones (`softDelete.plugin.js`) | Los listados: todos filtran por `deletedAt: null`, muchos por `isActive` (`?status`, `/actives`) y casi todos ordenan por fecha |
| De texto, en español | Una por colección (`textIndex.js`) | `?q=`. Con `language_override`: el campo `language` de las experiencias (`ca`, `eu`, `gl`...) no se toma como el idioma del índice, que MongoDB no admite |
| `{ difficulty }`, `{ distance }` | `routes` | `?difficulty=`, `?distanceMin=`, `?sort=distance` |
| `{ difficultyLevel }` | `routes` | `?sort=difficulty`: un campo interno (1, 2, 3) que el modelo pone a partir de `difficulty` y no sale en las respuestas. Al arrancar, la API se lo pone a las rutas que aún no lo tienen |
| `{ state, startAt }` | `departures` | `?state=scheduled&from=...`: las próximas, las de un mes |
| `{ experienceId, startAt }` | `departures` | Las salidas de una experiencia y la regla de no repetir hora |
| `{ experienceId, state, startAt }` | `departures` | Las salidas reservables de varias experiencias: `priceFrom`, `nextDepartureAt` y los filtros de precio y fecha del Shop |
| `{ type, cc }` | `bikes` | `?type=` y `?ccMin=` |
| `{ ownerType, ownerId, position }` | `images` | La galería de un dueño, en orden |
| Las claves externas (`categoryId`, `hostId`, `userId`, `roleId`...) | Cada colección | Los filtros por relación, las cascadas y la visibilidad |
| Únicos: `slug`, `email`, `sku`, el nombre de la categoría, la etiqueta del rol, el lugar | Cada colección | Que no se repitan (409) |
| `{ coordinates: "2dsphere" }` | `locations` | Consultas geográficas |
| `expiresAt` con TTL | `revokedtokens` | La lista negra se vacía sola cuando los tokens habrían caducado |
| `{ userId, key }` único y `expiresAt` con TTL | `idempotency_keys` | Una clave por usuario (dos peticiones que la reservan a la vez chocan) y que caduque sola a las 24 h |
| `{ orderId }` único | `seat_reservations` | Una reserva por pedido: la clave que hace idempotente toda la compra |
| `{ state, expiresAt }` | `seat_reservations` | La red de seguridad: las `held` que pagos no ha confirmado ni soltado a tiempo |
| `{ "lines.departureId", state }` | `seat_reservations` | Las reservas activas de una salida (`check:integrity` y no desactivar una salida con plazas vendidas) |

Los índices los crea Mongoose al arrancar (`autoIndex`), y los tests, en su base de datos temporal (`syncIndexes`). Crearlos no cambia ningún documento.

## La parte pública

La web pública (Home, Shop y detalle de una experiencia) tiene su propio módulo: **`/api/shop`**, la tienda. Son seis `GET` públicos, sin token, que dan a cada pantalla lo que necesita en la forma en que lo necesita. No tienen consultas propias: `services/shop.service.js` traduce sus parámetros a los de los services de cada colección (experiencias, salidas, imágenes) y siempre lee con la [visibilidad pública](#activo--inactivo-frente-a-eliminado), también con sesión de admin, porque es la tienda y no el panel. Lo inactivo, o lo que cuelga de algo inactivo, no aparece, y por slug da 404.

Al contrario que el resto de la API, la tienda responde **`{ data }`** y, en el listado, **`{ data, pagination }`**, con el total en el cuerpo. Los errores, con el formato de siempre.

### Los endpoints

| Pantalla | Petición | Responde |
|---|---|---|
| Home | `GET /api/shop/categories` | `{ data: [categorías] }`: las que tienen alguna experiencia visible, con `experienceCount` y `coverImage`, de más a menos |
| Home | `GET /api/shop/hosts` | Lo mismo con los anfitriones |
| Home | `GET /api/shop/locations` | Lo mismo con las ubicaciones (el origen y el destino de la ruta de cada experiencia) |
| Shop | `GET /api/shop/experiences?category=&host=&location=&search=&page=&limit=` | `{ data: [experiencias], pagination: { total, page, limit, totalPages } }` |
| Detalle | `GET /api/shop/experiences/:slug` | `{ data: experiencia }`, con su anfitrión entero y su galería (`images`) |
| Detalle | `GET /api/shop/experiences/:slug/departures` | `{ data: [salidas] }`: las reservables, de la más próxima a la más lejana |

Los tres carruseles admiten `?limit=` (de 1 a 50, 12 por defecto). Del Home al Shop se enlaza con el slug: una categoría lleva a `?category=<slug>`, un anfitrión a `?host=<slug>` y una ubicación a `?location=<slug>`.

### Los filtros del Shop

Todos opcionales y combinables:

| Parámetro | Ejemplo | Qué hace |
|---|---|---|
| `category` | `?category=montana-b8c930` | La categoría de su ruta, por slug |
| `host` | `?host=lucia-ferrer-b8c915` | Las de un anfitrión, por slug |
| `location` | `?location=palma-b8c921` | El origen o el destino de su ruta, por slug |
| `search` | `?search=montana` | Palabras del título o la descripción, con el índice de texto en español: sin distinguir mayúsculas ni acentos ("montana" encuentra "Montaña") y con sus variantes ("rutas" encuentra "ruta"). Son palabras enteras: "pir" no encuentra "Pirineos". Sin `sort`, las que mejor encajan primero. `.` o `*` no son una expresión regular |
| `difficulty` | `?difficulty=easy` | La dificultad de su ruta (`easy`, `medium`, `hard`) |
| `language` | `?language=en` | El idioma de la salida guiada |
| `priceMin` / `priceMax` | `?priceMax=100` | Alguna de sus salidas reservables cuesta eso |
| `from` / `to` | `?from=2026-12-01&to=2026-12-31` | Alguna de sus salidas reservables empieza en esas fechas |
| `hasDepartures` | `?hasDepartures=true` | Solo las que tienen alguna salida reservable |
| `sort` | `?sort=priceFrom` | `priceFrom` (más baratas), `nextDepartureAt` (más próximas), `title` o `createdAt`, con `-` delante para descendente. Por defecto, `-createdAt` (novedades), o la relevancia si hay `search`. Las que no tienen salidas van al final al ordenar por precio o fecha |
| `page` / `limit` | `?page=2&limit=12` | La página, desde 1, y su tamaño, de 1 a 50 (12 por defecto) |

- **Un slug que no existe** deja el Shop vacío, con un 200: `{ data: [], pagination: { total: 0, ... } }`. Uno con formato no válido (`?category=No Vale`) es un 400.
- **Una salida reservable** es activa, programada (`state: scheduled`), futura y con alguna plaza libre. Los filtros de precio y fecha se cumplen en la misma salida: `?priceMax=100&from=2026-12-01` es "alguna salida de diciembre por 100 € o menos".
- Un parámetro que no existe (`?categoryId=`), un valor no válido o un rango cruzado es un 400, como en cualquier listado.

### Lo que trae cada experiencia

Cada elemento del Shop tiene todo lo que necesita su tarjeta, sin más peticiones:

```json
{
  "_id": "6710a1b2c3d4e5f6a7b8c940",
  "title": "Tramuntana al amanecer",
  "slug": "tramuntana-al-amanecer-b8c940",
  "language": "es",
  "duration": 5,
  "maxParticipants": 8,
  "host": { "_id": "6710a1b2c3d4e5f6a7b8c915", "name": "Lucía Ferrer", "slug": "lucia-ferrer-b8c915" },
  "route": {
    "title": "Caminos de Mallorca",
    "distance": 120,
    "duration": 3,
    "difficulty": "medium",
    "category": { "name": "Montaña", "slug": "montana-b8c930" },
    "startLocation": { "city": "Palma", "region": "Islas Baleares", "country": "España" },
    "endLocation": { "city": "Sóller", "region": "Islas Baleares", "country": "España" }
  },
  "coverImage": { "url": "https://images.unsplash.com/photo-1504360018049-b4a46e46e50e?w=1600&q=75&fm=jpg&fit=crop&auto=format", "alt": "Las curvas de la carretera de Sa Calobra desde el aire, al atardecer" },
  "guideBike": { "brand": "BMW", "model": "R 1250 GS", "license": "A" },
  "priceFrom": 89,
  "nextDepartureAt": "2026-11-08T06:00:00.000Z",
  "nextDepartureSeatsLeft": 3
}
```

(Recortado: los `_id` de las relaciones y los campos comunes también vienen.)

- `priceFrom`, `nextDepartureAt` y `nextDepartureSeatsLeft` salen de sus salidas reservables: el precio más bajo, la fecha más cercana y las plazas libres de esa salida (descontadas las pagadas y las apartadas). Si no tiene ninguna, `null` (la tarjeta enseña "Sin fechas").
- `coverImage` es la foto principal, o `null`.
- En el **detalle**, además, `host` viene entero (`biography`, `coverImage` y su usuario, sin el email) e `images` es su galería activa, por posición, para el carrusel.

### Las salidas del detalle

`GET /api/shop/experiences/:slug/departures` da las activas, programadas y futuras, de la más próxima a la más lejana. Cada una trae `startAt`, `endAt`, `price`, `capacity`, `state`, `sku` y sus plazas:

- `seatsBooked`: las reservadas. No se envían en el body (al crear, `is not allowed`; al editar, `cannot be changed`): las cambiarán las reservas.
- `seatsLeft`: las libres, `capacity - seatsBooked`.
- `isFull`: si no queda ninguna. Una salida completa sale en el detalle, marcada, pero no es reservable: no cuenta para `priceFrom`, `nextDepartureAt` ni los filtros por salidas.

La capacidad no puede bajar de las reservadas (409). Es la parte de las salidas del diseño de las reservas, que está en [`DATABASE.md`](../DATABASE.md#14-reservas-diseño): cuando lleguen, reservar será incrementar `seatsBooked` con una escritura condicional, y el cliente no cambia.

### Cuántas consultas cuesta

`shop.test.js` cuenta las consultas a MongoDB de cada petición de la tienda y falla si una pasa de su presupuesto: no crecen con el número de experiencias (no hay N+1). Lo oculto se calcula una vez por petición (`visibilityCache`, en `services/visibility.js`) y se reutiliza en el listado, la moto del guía y las fotos; cada carrusel solo presenta su lista.

Lo pesado lo hace MongoDB, no Node:

- **Ordenar por `priceFrom` o `nextDepartureAt`**: una agregación cruza cada experiencia con sus salidas reservables (`$lookup` por el índice `{ experienceId, state, startAt }`), ordena y corta la página. A Node solo llegan los `_id` de la página y el total (`experienceRepository.findPageByComputedSort`).
- **Los carruseles**: los recuentos salen de un `$group` (`experienceRepository.countFacets`). A Node llega un número por categoría, anfitrión o ubicación, no las experiencias.
- **La búsqueda**: usa el índice de texto (`$text`). El test lo comprueba con `explain()`: `TEXT_MATCH` sobre un `IXSCAN`, nunca `COLLSCAN`.

## El carrito

Cada cliente con sesión tiene un carrito con las salidas que quiere reservar. Sin sesión no hay carrito: los cinco endpoints de `/api/cart` responden 401, y siempre se trabaja con el carrito de quien tiene la sesión (no hay `:userId` en la ruta). El carrito **no aparta plazas**: solo las reservas tocarán `seatsBooked`. Por eso el precio y las plazas libres se vuelven a mirar cada vez que se lee.

En Routly se compran plazas en salidas guiadas, así que el carrito encaja así:

| En un carrito | En Routly |
|---|---|
| El producto | La experiencia (`experienceId`) |
| La variante (`id_variant`) | La salida (`departureId`), con su SKU, fecha y precio |
| La cantidad | Las plazas (`quantity`) |
| El precio | El precio por persona de la salida, copiado al añadirla (`price`) |
| El stock | Las plazas libres de la salida (`seatsLeftOf`, las mismas que enseña la tienda) |

### Las piezas

Sigue las mismas capas que el resto: `routes/cart.routes.js` → `controllers/cart.controller.js` → `services/cart.service.js` → `repositories/cart.repository.js` y `cartItem.repository.js` → `models/cart.model.js` y `cartItem.model.js`. Las reglas están solo en el service:

| Función | Qué hace |
|---|---|
| `available(departure, quantity)` | Si se pueden pedir esas plazas ahora: la salida existe, se ve en la tienda, está programada, no ha empezado y tiene plazas libres. Devuelve el motivo si no |
| `stock(departure)` | Las plazas libres de la salida |
| `totals(items)` y `totalItems(items)` | El total en euros y las plazas, solo de las líneas que cuentan. Se suma en céntimos, sin errores de coma flotante |
| `recalculate(cart)` | Vuelve a mirar cada línea con su salida de ahora, le pone un estado y guarda los totales en el carrito |
| `find(user)` | El carrito del usuario ya recalculado; si no tiene, uno vacío sin crearlo |
| `addItem`, `updateItem`, `removeItem`, `clear` | Los cambios. Cada uno devuelve el carrito entero recalculado, así el cliente solo sustituye lo que tenía |

### Reglas

- **Un carrito activo por usuario**, con un índice único parcial (`userId` con `status: "active"`). Se crea al añadir la primera salida, dentro de su transacción; si dos peticiones lo crean a la vez, la segunda choca con el índice y se repite una vez, ya con el carrito creado.
- **Una línea por salida** (índice único `cartId` + `departureId`): añadir la misma salida otra vez suma plazas.
- **Límites** (`CART_LIMITS`): como mucho 10 plazas de una misma salida (también al sumar) y 20 salidas distintas.
- **El precio y los totales los pone la API.** Un `price`, `total` o `totalItems` en el body es un 400 (`is not allowed`).
- **Vaciar borra las líneas** de verdad: un carrito no tiene papelera. El carrito se queda, vacío, para la próxima vez.
- **Las líneas no se borran solas.** Si su salida cambia, el cliente lo ve en el estado de la línea y decide.

### El estado de cada línea

Al leer el carrito, `recalculate` le pone a cada línea un `status` (no se guarda):

| `status` | Cuándo | ¿Cuenta en el total? |
|---|---|---|
| `ok` | Se puede comprar tal cual | Sí |
| `price_changed` | La salida ha cambiado de precio desde que se añadió. La línea pasa al precio nuevo y trae `previousPrice` esta vez | Sí |
| `not_enough_seats` | Pide más plazas de las que quedan libres (`stock` dice cuántas) | No |
| `unavailable` | La salida ya no se puede reservar: cancelada, pasada, oculta o eliminada | No |

Cada línea trae también su `subtotal`, su `stock` y lo justo de su salida (`slug`, `sku`, fechas) y de su experiencia (`slug`, `title`, portada y anfitrión) para pintarla sin otra petición:

```json
{
  "data": {
    "_id": "…",
    "items": [
      {
        "_id": "…", "departureId": "…", "experienceId": "…",
        "quantity": 2, "price": 120, "subtotal": 240, "stock": 6, "status": "ok",
        "departure": { "slug": "pirineo-en-moto-2026-12-13-…", "sku": "RTL-DEP-261108-7QX2M", "startAt": "…", "endAt": "…" },
        "experience": { "slug": "pirineo-en-moto-…", "title": "Pirineo en moto", "coverImage": { "url": "…" }, "hostName": "Ana Rutas" }
      }
    ],
    "totalItems": 2,
    "total": 240,
    "currency": "EUR",
    "updatedAt": "…"
  }
}
```

### Errores del carrito

Llevan un `code` para que la web los distinga sin leer el mensaje:

| `code` | Código | Cuándo |
|---|---|---|
| `DEPARTURE_NOT_FOUND` | 404 | La salida que se añade no existe |
| `DEPARTURE_NOT_AVAILABLE` | 409 | La salida no se puede reservar (cancelada, pasada u oculta) |
| `NOT_ENOUGH_SEATS` | 409 | No quedan tantas plazas. `details` dice cuántas: `only 2 seats left` |
| `CART_FULL` | 409 | Ya hay 20 salidas distintas en el carrito |
| `CART_ITEM_NOT_FOUND` | 404 | La línea no está en mi carrito (la de otro usuario tampoco: no se confirma que exista) |
| `IDEMPOTENCY_IN_PROGRESS` | 409 | Otra petición con la misma `Idempotency-Key` sigue en curso. Lleva `Retry-After: 1` |
| `IDEMPOTENCY_KEY_REUSED` | 422 | La `Idempotency-Key` ya se usó con otra petición (otro body) |

Más de 10 plazas de una salida, también al sumar, es un 400 de validación en `quantity`. Una `Idempotency-Key` que no es un UUID v4, un 400 en `Idempotency-Key`.

En la gateway, `/api/cart` está en su tabla de rutas protegidas (`api cart`): el token se comprueba en la puerta. La cabecera `Idempotency-Key` pasa tal cual a la API y `Idempotent-Replayed` vuelve al cliente.

### Peticiones a la vez e idempotencia

El carrito tiene que cuadrar aunque lleguen varias peticiones a la vez del mismo cliente (dos pestañas, doble clic) y aunque la misma llegue dos veces (la red corta la respuesta y se reintenta). Sin protección, pasa esto:

| Carrera | Qué saldría mal | Qué lo evita |
|---|---|---|
| Dos `POST` de la misma salida a la vez | Las dos leen 9 plazas, suman 1 y guardan: 10 cuando deberían ser 11 (un 400), o se pierde una suma | El bloqueo del carrito: la segunda espera a que la primera termine y lee lo que dejó |
| 21 salidas distintas a la vez con 19 en el carrito | Las dos cuentan 19 y entran: 21 líneas, por encima del tope | El mismo bloqueo: el recuento lo hace una detrás de otra |
| Añadir y que falle a medias | El carrito creado sin línea, o la línea sin los totales | La transacción: o se guarda todo o nada |
| La misma petición dos veces (doble clic, reintento) | Suma las plazas dos veces | La `Idempotency-Key` |

**La transacción.** MongoDB tiene transacciones en un replica set (ver [Configuración](#configuración)). `utils/transaction.js` exporta `withTransaction(fn)`, que es `mongoose.connection.transaction(fn)`: abre una sesión, ejecuta `fn(session)` y hace commit; si algo lanza un error, deshace todo. Si choca con otra transacción (`TransientTransactionError`, por ejemplo un `WriteConflict`), la repite sola. Cada consulta de dentro lleva `{ session }`: por eso los repositorios del carrito la aceptan en todas sus funciones.

**El bloqueo pesimista.** Lo primero que hace cada operación del carrito, dentro de su transacción, es `cartRepository.lock(userId, { session })`: un `findOneAndUpdate` del carrito con `$inc: { lockVersion: 1 }`. Escribir el documento lo bloquea hasta el commit, así que otra transacción que quiera ese carrito espera (o choca y se repite) y, cuando sigue, ya ve los cambios de la primera. Es lo mismo que en SQL:

| SQL | MongoDB (Routly) |
|---|---|
| `BEGIN` | `withTransaction(async (session) => …)` |
| `SELECT … FROM carts WHERE user_id = ? FOR UPDATE` | `Cart.findOneAndUpdate({ userId, status: "active" }, { $inc: { lockVersion: 1 } }, { session })` |
| Leer y cambiar las líneas | `cartItemRepository.*(…, { session })` |
| `COMMIT` (o `ROLLBACK` si falla) | Al terminar `fn` (o si lanza) |

Al añadir, `lock` crea el carrito si no existe (`upsert`). Leer el carrito (`GET`) también lo bloquea, porque `recalculate` guarda los totales. Dos usuarios distintos no se bloquean: cada uno bloquea solo su carrito.

**La idempotencia.** Cambiar las plazas, quitar una línea y vaciar ya son idempotentes: repetirlos deja lo mismo. Añadir no (repetirlo suma otra vez), así que `POST /api/cart/items` admite la cabecera `Idempotency-Key`, un UUID v4 que la web inventa por cada vez que el cliente pulsa "Añadir al carrito". El middleware `middlewares/idempotency.js` va en la ruta después de `authenticate` y `validate`, y guarda cada clave en `idempotency_keys` con un hash del body:

```mermaid
sequenceDiagram
    participant W as Web
    participant M as idempotency()
    participant K as idempotency_keys
    participant S as cartService.addItem
    W->>M: POST /api/cart/items + Idempotency-Key
    M->>K: ¿existe (userId, key)?
    alt clave nueva
        M->>K: la reserva (processing, lockedUntil +30 s)
        M->>S: sigue
        Note over S,K: en la misma transacción: suma las plazas y guarda la respuesta (completed)
        S-->>W: 201 { data }
    else ya completada, mismo body
        K-->>W: 201 la respuesta guardada + Idempotent-Replayed: true
    else otro body
        M-->>W: 422 IDEMPOTENCY_KEY_REUSED
    else otra petición la está usando
        M-->>W: 409 IDEMPOTENCY_IN_PROGRESS + Retry-After: 1
    end
```

- **Sin cabecera, todo como siempre**: cada `POST` suma.
- **La respuesta se guarda en la transacción del cambio**: o se suman las plazas y queda la respuesta, o ninguna de las dos cosas. Nunca hay un cambio hecho sin su respuesta guardada.
- **Si la petición falla** (`NOT_ENOUGH_SEATS`, un 500...), `errorHandler` suelta la clave antes de responder, y el cliente puede reintentar con la misma.
- **Si la petición muere a medias** (se cae el servidor), la clave se queda en `processing` hasta su `lockedUntil` (30 s); después, otra petición con la misma clave la retoma.
- **Dos peticiones con la misma clave a la vez**: la segunda choca con el índice único `{ userId, key }` y recibe el 409. La clave de otro usuario es otra clave.
- **Caduca sola** a las 24 h (índice TTL en `expiresAt`).

## Las plazas de los pedidos (`/internal`)

Los pedidos, los cobros con Stripe, las entradas y el check-in son del [servicio de pagos](../moto-routes-payment/README.md) (`/payments`). La API se queda con lo suyo: las salidas y **cuántas plazas ocupa cada pedido**, en `seat_reservations`. Pagos se las pide por HTTP, por la red interna (`/internal`, que la gateway no reparte), y cada llamada es **idempotente por `orderId`**: pagos puede repetirla sin miedo si se corta la red ([ADR 0001](../docs/adr/0001-servicio-de-pagos.md), [contrato](../contracts/internal-reservations.json)).

```mermaid
sequenceDiagram
    participant P as Pagos
    participant A as API
    P->>A: POST /internal/reservations { orderId, userId, expectedTotal, expiresAt }
    Note over A: transacción: bloquea el carrito, recalcula,<br/>aparta las plazas (seatsHeld) y vacía el carrito
    A-->>P: 201 la reserva held, con la foto de cada línea
    P->>A: POST /internal/reservations/:orderId/confirm (al cobrar)
    Note over A: de seatsHeld a seatsBooked
    P->>A: POST /internal/reservations/:orderId/release (caducado, cancelado o reembolso)
    Note over A: devuelve las plazas a la salida
```

| Estado | Qué significa | Las plazas |
|---|---|---|
| `held` | El pedido aún no se ha pagado | En `seatsHeld` |
| `confirmed` | Pagado | En `seatsBooked` |
| `partially_released` | Pagado, con entradas reembolsadas (`lines[].releasedSeats`) | Las que quedan, en `seatsBooked` |
| `released` | Caducado, cancelado o reembolsado entero (`releaseReason`) | Devueltas |

Cada salida tiene `seatsBooked` (pagadas) y `seatsHeld` (apartadas). Las libres son `capacity - seatsBooked - seatsHeld`. Solo cinco funciones de `departureRepository` cambian esos números (`hold`, `book`, `release`, `bookLate` y `unbook`), cada una con un `updateOne` condicional (`$expr`) dentro de la transacción: nunca más plazas ocupadas que `capacity` y nunca negativas. Así, 20 pedidos a la vez a por las 5 últimas plazas dan 5 reservas y 15 `NOT_ENOUGH_SEATS`.

**La red de seguridad.** `server.js` suelta cada minuto (`reservationService.releaseStale`) las reservas `held` que pagos no ha confirmado ni soltado pasados `expiresAt` + `RESERVATION_GRACE_MINUTES`: si pagos se cae, las plazas no se quedan apartadas para siempre.

| `code` | Código | Cuándo |
|---|---|---|
| `CART_EMPTY`, `CART_NOT_READY`, `CART_TOTAL_CHANGED` | 409 | El carrito está vacío, alguna línea no se puede comprar o el total no es el que vio el comprador |
| `NOT_ENOUGH_SEATS` | 409 | Otro se llevó las plazas mientras tanto |
| `OWN_EXPERIENCE` | 403 | Un anfitrión no compra en sus experiencias |
| `ORDER_ID_TAKEN` | 409 | Ese `orderId` ya es de otro usuario |
| `RESERVATION_NOT_FOUND` | 404 | No hay reserva para ese pedido |
| `RESERVATION_RELEASED`, `SEATS_GONE` | 409 | Confirmar una reserva ya soltada (y, si pagó tarde, ya no caben) |
| `RESERVATION_NOT_CONFIRMED`, `RELEASE_EXCEEDS_SEATS` | 409 | Soltar unas plazas de una reserva sin pagar, o más de las que tiene |
| `DEPARTURE_HAS_BOOKINGS` | 409 | Eliminar o desactivar una salida con plazas vendidas o apartadas |

Las piezas: `routes/internal.routes.js` (con `middlewares/internalAuth.js`, que compara `X-Internal-Token` en tiempo constante), `services/reservation.service.js` (`reserve`, `confirm`, `release` y `releaseStale`) y `repositories/seatReservation.repository.js`. Sin `INTERNAL_API_TOKEN` en el `.env`, `/internal` ni se monta y comprar responde 503 en pagos. Los tests del contrato (`contracts/`) se pasan en los dos lados.

Los pedidos que hizo la API antes del servicio de pagos se pasaron con `npm run migrate:payments` (en la raíz). Los datos de ejemplo de pagos (`npm run seed` en la raíz) se cargan después de los de la API y son coherentes con sus `seat_reservations`.

## Activo / inactivo frente a eliminado

Son dos cosas distintas y se gestionan con operaciones independientes, en todas las colecciones:

| Campo | Qué indica | Cómo se cambia |
|-------|------------|----------------|
| `isActive` | Si el documento está activo o inactivo | `PATCH /:id/active` con `{ "isActive": true }` o `{ "isActive": false }` |
| `deletedAt` | Si está eliminado (soft delete) | `PATCH /:id/delete` |

- Para el admin, un documento inactivo sigue apareciendo en el listado, en `/inactives` y por ID o slug, y se puede editar. Lo que no se puede es usarlo en documentos nuevos.
- **En público** (sin token, o con uno que no es de admin) no se ve ni él ni lo que cuelga de él (ver [Integridad referencial](#integridad-referencial)).
- Desactivar nunca elimina: `deletedAt` no se toca.
- Eliminar no cambia el estado: el documento conserva `status` e `isActive`, y lo que lo marca como eliminado es `deletedAt`. Así se puede restaurar como estaba.
- Un documento eliminado no se puede activar con `/active` (404). La única forma de recuperarlo es restaurarlo.
- `status` es `active` o `inactive`, e `isActive` se deriva de él en el modelo (también en los `updateOne` y `updateMany`), por eso siempre coinciden.
- Activar algo que ya está activo (o desactivar algo inactivo) devuelve el documento tal cual: no se escribe y `updatedAt` no cambia.

## Soft delete y papelera

Nada se borra físicamente desde la API.

- `PATCH /:id/delete` fija `deletedAt` a la fecha actual. No toca `status` ni `isActive`.
- Un documento eliminado no aparece en ningún listado y devuelve **404** en GET (por ID, slug o SKU), en el PATCH y si se intenta eliminar otra vez.
- La única consulta que devuelve eliminados es `GET /deleted` (la papelera), del eliminado más reciente al más antiguo.
- No existe ningún endpoint `DELETE`: como el documento se modifica y no se borra, se usa `PATCH`.
- El plugin `softDelete` añade `deletedAt: null` a todas las consultas con filtro (búsquedas, recuentos, `distinct`, actualizaciones, reemplazos y borrados), salvo que la consulta ya indique `deletedAt` o pida incluirlos con `.setOptions({ withDeleted: true })` (lo usan las comprobaciones de duplicados y el rehacer los slugs de las salidas). Es la única fuente de ese filtro: los repositorios no lo repiten. No cubre `aggregate`: un pipeline tiene que empezar con `{ $match: { deletedAt: null } }`.
- Si un dato único (nombre, email, lugar, usuario de un anfitrión) lo tiene un documento de la papelera, el 409 lo dice: `A category with this name already exists in the trash`. Lo que toca es restaurarlo, no crear otro.

### Restaurar

`PATCH /:id/restore` deshace el soft delete: pone `deletedAt` a `null`.

| Body | Resultado |
|------|-----------|
| `{ "isActive": true }` | Restaurado y activo (`status: "active"`) |
| `{ "isActive": false }` | Restaurado pero inactivo (`status: "inactive"`) |
| Sin body | Restaurado con el estado que tenía al eliminarlo |

- Solo actúa sobre documentos eliminados. Si no lo está responde **409** (`Route is not deleted`); si no existe, **404**.
- Si alguna de sus referencias está en la papelera, **409** (ver [Reglas entre colecciones](#reglas-entre-colecciones)).
- `deletedAt` y `status` cambian en la misma operación.

## Imágenes

Todas las imágenes van en una sola colección. Cada una apunta a su dueño con `ownerType` (la colección) y `ownerId` (el documento). Solo se guarda la URL: no hay subida de archivos.

- **Quién puede tener imágenes** sale de un único registro, `IMAGE_OWNERS` en `models/imageOwners.js`: `route`, `user`, `host`, `experience`, `category` y `location`. Para que otra colección tenga imágenes basta con añadir una línea.
- **Imagen principal.** La primera imagen de cada dueño es la principal (`isCover: true`): portada de la ruta, foto de perfil del usuario o del anfitrión. Al marcar otra, la anterior se desmarca. Una imagen inactiva o eliminada no puede ser la principal: si se desactiva o se elimina, pasa a serlo la siguiente por `position`.
- **`coverImage`.** Rutas, usuarios y anfitriones devuelven su imagen principal en `coverImage: { _id, url, alt }`, o `null`. La galería completa se pide con `GET /api/images?ownerType=route&ownerId=<id>`.
- **Cascada con la papelera.** Al eliminar un documento, sus imágenes se eliminan con el mismo `deletedAt`. Al restaurarlo vuelven esas, tal como estaban (activas o inactivas, y la principal sigue siéndolo), pero no las que se habían eliminado antes a mano. Son dos escrituras sin transacción: ver `NOTES.md`.
- El dueño puede estar inactivo (así se preparan las imágenes de una ruta antes de activarla), pero no eliminado.

## SKU de las salidas

Cada salida tiene un `sku`: su código comercial, el que verán reservas, facturas y soporte. Por ejemplo, **`RTL-DEP-261108-7QX2M`**.

| Segmento | Qué es |
|---|---|
| `RTL` | Prefijo de Routly |
| `DEP` | Tipo de producto (*departure*) |
| `261108` | Día del alta (`AAMMDD`) en hora de Madrid |
| `7QX2M` | 5 caracteres aleatorios en Crockford Base32: sin `I`, `L`, `O` ni `U`, para que no se confundan al leerlos |

- Es obligatorio, único (también en la papelera) y lo genera el servidor: el cliente no lo envía.
- **No cambia nunca**, aunque se cambie la fecha de la salida: por eso lleva la fecha del alta. El slug, en cambio, sí sigue a la fecha de salida y al título de la experiencia.
- Es un identificador público: las relaciones internas siguen usando `_id`.
- Se genera en `utils/sku.js` y tiene tests en `utils/sku.test.js` (`npm test`).

## Validación (Zod)

Todo lo que envía el cliente se valida con esquemas de Zod **antes de llegar al controlador**.

- Cada colección tiene sus esquemas en `src/schemas/<recurso>.schema.js`: `create<Recurso>Schema` para el POST y `update<Recurso>Schema` para el PATCH (los mismos campos, opcionales). Son `z.strictObject`: un campo que no está en el esquema es un 400 en ese campo (`color is not allowed`), no se descarta sin avisar. Algunas tienen además reglas entre campos con `.refine()`: `latitude` y `longitude` juntas, `endAt` después de `startAt`, `minParticipants` no mayor que `maxParticipants`.
- Los comunes están en `src/schemas/common.schema.js`:

| Esquema | Valida |
|---------|--------|
| `idParamSchema` | `:id` con formato de ObjectId (24 caracteres hexadecimales) |
| `slugParamSchema` | `:slug` en minúsculas, números y guiones |
| `objectIdSchema` | Las referencias (`roleId`, `categoryId`...) |
| `setActiveSchema` | Body de `/active`: `isActive` obligatorio y booleano |
| `restoreSchema` | Body de `/restore`: `isActive` opcional |
| `cannotChange(...campos)` | Campos que existen pero no se pueden cambiar en un PATCH: 400 `<campo> cannot be changed` |
| `clearable(campos, ...nombres)` | Campos opcionales que en un PATCH se vacían enviando `null` (el repositorio lo convierte en `$unset`) |

- Se aplican en las rutas con el middleware `validate` (`src/middlewares/validate.js`), que valida `params`, `query` y `body`:

```js
router.post("/", validate({ body: createRouteSchema }), routeController.create);
router.patch("/:id", validate({ params: idParamSchema, body: updateRouteSchema }), routeController.update);
router.get("/", validate({ query: imageQuerySchema }), imageController.list);
```

- Si los datos son válidos, `req.params`, `req.body` y `req.query` se sustituyen por la versión limpia: textos sin espacios sobrantes, el SKU en mayúsculas y las fechas como `Date`.
- El cliente no puede fijar `slug`, `sku`, `status`, `isActive`, `deletedAt`, `isSystem` ni `passwordHash`: no están en los esquemas y se rechazan.
- El body admite como mucho 50 kB (`express.json({ limit: "50kb" })`); si es mayor, 413.

**Reglas de los campos que no son solo longitud o formato**

| Campo | Regla |
|---|---|
| `routes.distance`, `routes.duration` | Mayor que 0; como mucho 5.000 km y 240 h |
| `routes.title`, `experiences.title` | Entre 2 y 120 caracteres |
| `experiences.duration` | Mayor que 0; como mucho 720 h (30 días) |
| `experiences.language` | `es`, `en`, `fr`, `de`, `it`, `pt`, `ca`, `eu` o `gl` (los mismos que ofrece el panel) |
| `departures.price` | Entre 0 y 100.000 €, con dos decimales como mucho |
| `departures.startAt`, `endAt` | ISO 8601 con hora y zona; `startAt` en el futuro al crear y al cambiarla, y sin otra salida de la misma experiencia a esa hora |
| `departures.capacity` | Entre el mínimo y el máximo de participantes de su experiencia |
| `departures.state` | `completed` solo si la salida ya terminó; una `cancelled` no se reabre |
| `users.password` | Entre 8 y 128 caracteres, con al menos una letra y un número |
| `images.url` | Solo `https` |
| `roles.label` | Única, sin distinguir mayúsculas ni tildes |
| `locations.region` | Vacía es "sin región": no se guarda, y al editar se borra |

Se pueden vaciar con `null` en el PATCH: `description` (rutas, categorías, roles y experiencias), `meetingPoint`, `biography`, `alt`, `region`, y `latitude` con `longitude` (las dos a la vez).
- Si no lo son, Zod lanza un error y el `errorHandler` responde 400 con un `details` por campo. No se llega a consultar la base de datos.
- El modelo de Mongoose mantiene sus propias reglas como segunda barrera. Los límites y las listas cerradas están una sola vez, en constantes del modelo (`ROUTE_LIMITS`, `ROUTE_DIFFICULTIES`, `EXPERIENCE_LANGUAGES`...), y el esquema de Zod las importa: un límite se cambia en un solo sitio.
- Swagger genera los cuerpos de las peticiones a partir de estos mismos esquemas (`z.toJSONSchema`), así que la documentación siempre coincide con la validación.

## Manejo de errores

En tres capas:

1. **Rutas:** `validate()` con Zod rechaza la petición antes de llegar al controlador. En los `PATCH`, además, los campos que no se pueden cambiar (`cannotChange()` en `schemas/common.schema.js`).
2. **Services:** antes de escribir, cada operación lee el documento sin relaciones (una consulta) y comprueba que existe y está en un estado que la permite (funciones de `services/references.js`). Después de editar, activar o restaurar, la respuesta es la misma que la de un GET. Lanzan errores controlados con `utils/errors.js` (`notFound`, `conflict`, `badRequest`, `fieldError`).
3. **Server:** un único middleware global, `src/middlewares/errorHandler.js`, convierte cualquier error en la respuesta. Los controladores no llevan `try/catch`: Express 5 le pasa solo cualquier error de una función `async`.

Todas las respuestas de error tienen el mismo formato:

```json
{
  "statusCode": 400,
  "error": "Bad Request",
  "message": "Validation failed",
  "details": [
    { "field": "categoryId", "message": "categoryId must reference an active category" }
  ]
}
```

`details` solo aparece en errores de validación (de Zod, de Mongoose o de una referencia) y en `NOT_ENOUGH_SEATS`, y `code` en algunos 401 (`TOKEN_EXPIRED`, `TOKEN_INVALID`) y en los errores del carrito (ver [El carrito](#el-carrito)).

| Caso | Código |
|------|--------|
| Validación de Zod (campo requerido, vacío, enum, mín./máx., tipo, formato) | 400 |
| `id`, `slug` o `sku` con formato no válido | 400 |
| Referencia que no existe, está eliminada o inactiva | 400 |
| Regla de un campo (fecha pasada, plazas de más...) | 400 |
| `PATCH /:id` sin ningún campo que cambiar: `No fields to update` | 400 |
| Campo que no está en el esquema: `<campo> is not allowed`, con `details` | 400 |
| Campo que no se puede cambiar en un `PATCH` (`_id`, `slug`, `sku`, `userId`...): `<campo> cannot be changed`, con `details` | 400 |
| JSON mal formado | 400 |
| Validación del modelo de Mongoose (segunda barrera) | 400 |
| Sin token, o con un token caducado, manipulado o de un usuario desactivado o eliminado: `Authentication required` | 401 |
| Login con credenciales no válidas: `Invalid email or password` | 401 |
| Con sesión, pero sin el rol o sin ser el dueño: `You do not have permission to access this resource` | 403 |
| Body de más de 50 kB | 413 |
| Documento no encontrado o eliminado, también si se elimina mientras se edita | 404 |
| Endpoint inexistente | 404 |
| Eliminar con dependientes, tocar un rol base, o cambiar el mínimo o el máximo de participantes de una experiencia por debajo o por encima de sus salidas | 409 |
| Restaurar algo que no está eliminado, o con una referencia eliminada | 409 |
| Valor único repetido (email, nombre, etiqueta de rol, lugar, slug...). Si lo tiene un documento de la papelera, el mensaje acaba en `in the trash` | 409 |
| Un admin que se quita el rol, se desactiva o se elimina a sí mismo, o el último admin activo | 409 |
| El JWKS del servicio de auth no responde y no hay clave en caché: `Authentication service unavailable` | 503 |
| Error inesperado | 500 |

> [!NOTE]
> En los errores 500 el cliente solo recibe `"Internal server error"`. La traza completa se muestra en la consola del servidor y nunca en la respuesta.

## Autenticación y autorización

La API usa **JWT** para saber quién llama (autenticación), **roles** para saber qué puede hacer (RBAC) y la **propiedad del recurso** para saber sobre qué (ABAC). Los tokens no los firma la API: los firma el **servicio de auth** (`moto-routes-auth`, puerto 3002) con su clave privada RSA, y la API los comprueba con la clave pública que auth publica en su JWKS. Así la API no guarda ningún secreto con el que se pueda fabricar un token.

### El flujo

```mermaid
sequenceDiagram
    participant C as Cliente
    participant Au as Auth (3002)
    participant A as API (3000)
    C->>Au: POST /auth/login { email, password }
    Au-->>C: { user }<br/>Set-Cookie: routly_session=<token RS256, 15 min>; routly_refresh=<opaco, 7 d>
    C->>A: PATCH /api/experiences/:id<br/>Cookie: routly_session=<token> (o Authorization: Bearer <token>)
    A->>Au: GET /auth/.well-known/jwks.json (la primera vez; caché 10 min)
    A->>A: authenticate: firma RS256, iss, aud, caducidad, lista negra, usuario activo, tokenVersion
    A->>A: authorizeRoles y service (ABAC)
    A-->>C: 200, o 401 TOKEN_EXPIRED / 403
    C->>Au: POST /auth/refresh (al recibir TOKEN_EXPIRED)
    Au-->>C: cookies nuevas
```

1. El login, el registro, el logout, la renovación (`/auth/refresh`) y el cambio de contraseña están en auth (ver el README de `moto-routes-auth`). La API no tiene ninguno de esos endpoints.
2. En cada petición, el token llega de una de dos formas:
   - **la cookie** `routly_session`, que el navegador manda sola: es lo que usa el panel (ver "La cookie de sesión");
   - **la cabecera** `Authorization: Bearer <token>`: Swagger, Postman y los tests. Si llegan las dos, manda la cabecera.
3. El token dura 15 minutos. Al caducar, la API responde `401` con `"code": "TOKEN_EXPIRED"` y el cliente pide uno nuevo a `POST /auth/refresh`. Cualquier otro token que no sirve da `"code": "TOKEN_INVALID"`.

| Pieza | Archivo | Qué hace |
|---|---|---|
| Contraseñas | `utils/passwd.js` | `hashPassword` y `verifyPassword` con Argon2id, para cuando el admin crea un usuario o le pone contraseña desde el panel |
| Configuración | `config/auth.js` | `AUTH_JWKS_URL`, `JWT_ISSUER` y `JWT_AUDIENCE`, y el JWKS remoto de `jose` (caché de 10 min; si llega un `kid` nuevo, lo vuelve a pedir como mucho cada 30 s) |
| Token | `utils/jwt.js` | `verifyToken`: solo RS256, con el emisor y la audiencia de auth, 30 s de margen de reloj. Caducado, 401 `TOKEN_EXPIRED`; firma, clave o claims malos, 401 `TOKEN_INVALID`; el JWKS no responde, 503 |
| Cookie de sesión | `config/cookies.js` | `sessionCookieName` y `readCookie` (sin `cookie-parser`). La API no pone ni borra cookies |
| Autenticación | `middlewares/authenticate.js` | Lee el token de la cabecera o, si no viene, de la cookie, lo verifica, mira la lista negra y comprueba que el usuario existe, está activo y conserva su `tokenVersion`. Deja `req.user = { id, email, role, name }`, con el rol leído de la base de datos, no del token |
| RBAC | `middlewares/authorize.js` | `authorizeRoles(...roles)`, `isAdmin`, `adminOnly`, `hostOrAdmin` y `authorizeOwnership(load, check)` |
| ABAC | `utils/access.js` | Funciones puras: `isOwnerOrAdmin`, `canAccessUserResource`, `canModifyHost`, `canModifyExperience`, `canModifyDeparture` y `canModifyImageOwner`. Los services cargan la cadena de dueños y lanzan `forbidden()` |
| Lista negra | `models/revokedToken.model.js` | Los `jti` de los tokens cerrados con logout. La escribe auth; `authenticate` la consulta en cada petición |

### La cookie de sesión

El panel no guarda el token: vive en una cookie que el JavaScript de la página no puede leer, así que un XSS no se lo puede llevar. **La pone y la borra el servicio de auth**; la API solo la lee.

| Opción | Valor | Por qué |
|---|---|---|
| Nombre | `routly_session`, o `__Secure-routly_session` con `Secure` | El prefijo `__Secure-` hace que el navegador solo la acepte por HTTPS. La API busca el nombre que diga `COOKIE_SECURE` |
| `HttpOnly` | Sí | El JavaScript no la lee |
| `SameSite` | `Strict` | El navegador no la manda en peticiones que vienen de otra web (CSRF) |
| `Path` | `/` | Viaja a la API (`/api`) y a auth (`/auth`) detrás del mismo origen |
| `Max-Age` | 15 minutos | Caduca a la vez que el token |

- **En los GET públicos** (`optionalAuth`), una cookie que ya no sirve no da 401: la petición sigue como anónima. Con la cabecera, un token que no sirve sigue siendo un 401.
- **CSRF.** Además de `SameSite=Strict`, con la cookie un POST o PATCH cuya cabecera `Origin` no sea la propia API, uno de `CORS_ORIGIN` o (fuera de producción) un `localhost` responde `403 Request origin not allowed`. Sin `Origin` (Postman, curl) se deja pasar. Con la cabecera `Authorization` no se comprueba: no viaja sola, como la cookie.
- **CORS.** En desarrollo el panel llama a `/api` a través del proxy de Angular, desde su propio origen. En producción la API responde con `credentials: true` para los orígenes de `CORS_ORIGIN`.

**Por qué cookie y no `localStorage`.** Ahí cualquier script de la página lo podría leer: con la cookie `httpOnly`, un XSS ya no se lleva la sesión, y `SameSite=Strict` más la comprobación del `Origin` cubren el CSRF que trae la cookie.

**El token** lleva `sub` (id del usuario), `role`, `tv` (su `tokenVersion`), `sid` (la sesión de auth) y `jti` (un UUID propio de cada token), además de `iss`, `aud`, `iat` y `exp`. Nunca la contraseña ni el correo. La API exige `sub`, `jti` y `exp`, y no se fía del `role` del token: lo lee de la base de datos.

**Cerrar sesiones.** El logout de auth mete el `jti` del token en la lista negra (`revokedtokens`, con un índice TTL que la vacía sola) y la API la consulta en cada petición: desde ese momento el token da `401 TOKEN_INVALID` aunque no haya caducado.

**`tokenVersion`** es un número del usuario (oculto, como `passwordHash`) que va dentro del token. Lo suben auth (cambio de contraseña, cerrar todas las sesiones, un refresh reutilizado) y la API (desactivar o eliminar al usuario, o cambiarle la contraseña desde el panel): desde ese momento, todos sus tokens anteriores responden 401. Reactivar o restaurar al usuario no les devuelve la vida.

**Por qué RS256 y no HS256.** Con HS256 la misma clave firma y verifica: cualquier servicio que comprueba tokens podría fabricarlos. Con RS256 solo auth tiene la clave privada; la API y la gateway solo tienen la pública, que no sirve para firmar. El JWKS además permite rotar la clave sin tocar la API: el `kid` del token dice cuál usar.

### Roles y matriz de permisos

| Rol | Puede |
|---|---|
| `admin` | Todo el panel y cualquier recurso |
| `host` | Lo de un rider, y gestionar **sus** experiencias, sus salidas, sus imágenes y su perfil de anfitrión |
| `rider` | Su cuenta, su perfil, su foto y su carrito (las reservas llegarán más adelante) |

| Endpoint | Anónimo | rider | host | admin |
|---|---|---|---|---|
| `GET` del catálogo (`/`, `/actives`, `/:id`, `/slug`, `/sku`) | ✔ | ✔ | ✔ | ✔ |
| `/inactives` y `/deleted` de cualquier colección | 401 | 403 | 403 | ✔ |
| Escrituras de rutas, categorías y ubicaciones | 401 | 403 | 403 | ✔ |
| Escrituras de experiencias y salidas | 401 | 403 | solo las suyas | ✔ |
| Escrituras de imágenes | 401 | su foto y las de sus motos | además, las de su perfil de anfitrión y sus experiencias | ✔ |
| Escrituras de motos (`/api/bikes`) | 401 | solo las suyas | solo las suyas | ✔ |
| `PATCH /api/hosts/:id` | 401 | 403 | solo el suyo | ✔ |
| Crear, activar, eliminar y restaurar hosts | 401 | 403 | 403 | ✔ |
| Todo `/api/users` y `/api/roles`, también leer | 401 | 403 | 403 | ✔ |
| `/api/profile/me*` | 401 | ✔ | ✔ | ✔ |
| `/api/profile/:userId` | 401 | solo el suyo | solo el suyo | ✔ |
| `/api/cart*` | 401 | el suyo | el suyo | el suyo |

"Las suyas" sigue la cadena de propiedad: `Host.userId` → `Experience.hostId` → `Departure.experienceId`. Un anfitrión no puede crear una experiencia en el perfil de otro, ni pasarle la suya. Si el recurso no existe, 404; si existe pero no es suyo, 403.

El orden es siempre el mismo: **autenticación → rol → validación → propiedad**. Sin token, un 401 antes que cualquier 400.

Los dos mensajes son fijos:

```json
401 → { "statusCode": 401, "error": "Unauthorized", "message": "Authentication required" }
403 → { "statusCode": 403, "error": "Forbidden", "message": "You do not have permission to access this resource" }
```

Un 401 lleva la cabecera `WWW-Authenticate: Bearer`. Si había token pero no sirve, además `error="invalid_token"` y un `code` en el body: `TOKEN_EXPIRED` o `TOKEN_INVALID` (el front puede decir "tu sesión ha caducado").

### El perfil pertenece al usuario

`users` es el núcleo de la autenticación (nombre, correo, hash, rol y estado) y `profiles` guarda los datos extendidos: `bio`, `phone`, `city`, `birthDate`, `experienceLevel`, `emergencyContact` y `updatedBy`. Sus motos están en su garaje (ver [El garaje](#el-garaje)). La relación es **User 1 → 1 Profile**: el perfil guarda el `userId` y el usuario no sabe nada del perfil. La foto es la `coverImage` del usuario.

El perfil no tiene vida propia: **todo pasa por `userService`**, que es el único que llama a `profileService`.

- **Nace con el usuario.** El registro, el alta del admin y el seed crean usuario y perfil a la vez. Si el perfil falla, se borra el usuario recién creado (MongoDB en standalone no tiene transacciones).
- **Se edita a través del usuario:** `PATCH /api/profile/me`, `PATCH /api/profile/:userId` o `PATCH /api/users/:id`, con un objeto `profile`. Cada cambio guarda `updatedBy` (el propio usuario o un admin) y actualiza el `updatedAt` del usuario.
- **Se elimina y se restaura con el usuario,** con el mismo `deletedAt`. No tiene estado ni papelera propios, ni endpoints para crearlo o eliminarlo.
- **Sale siempre dentro del usuario,** como `profile`.

Si un usuario se quedara sin perfil (por ejemplo, en una base de datos de antes de los perfiles), `npm run check:integrity` lo detecta y `npm run check:integrity -- --fix` le crea uno vacío.

### El garaje

Cada usuario (rider, host o admin) tiene un **garaje** con sus motos: hasta 10, en la colección `bikes` (**User 1 → N Bike**). Las gestiona él en `/api/bikes`; el admin, todas.

| | |
|---|---|
| Obligatorio | `brand`, `model` y `type` (`naked`, `sport`, `touring`, `trail`, `adventure`, `custom`, `enduro`, `scooter` o `classic`) |
| Ficha técnica (opcional) | `version`, `year`, `cc`, `hp` (cv), `torque` (Nm), `weight` (kg), `seatHeight` (mm), `km`, `color` y `nickname` |
| Carnet | `license` (`A1`, `A2` o `A`) **lo calcula la API**: A1 hasta 15 cv y 125 cc, A2 hasta 47 cv, A el resto. Se recalcula si cambian los cv o la cilindrada, así que nunca contradice la ficha |
| Modificaciones | Hasta 30: `{ type, title, description, date }`, con `type` en `exhaust`, `suspension`, `brakes`, `ecu`, `luggage`, `tyres`, `ergonomics`, `lighting`, `aesthetics` u `other`. En un PATCH, la lista se envía entera |
| Fotos | Imágenes con `ownerType: "bike"`; la primera es la portada (`coverImage`) |
| Principal | `isPrimary`: una por usuario. La primera que se da de alta lo es; al marcar otra, la anterior deja de serlo; al eliminarla, pasa a la siguiente |
| Pública o privada | `isPublic` (por defecto `true`). En público solo salen las públicas y activas de usuarios activos; su dueño las ve todas en `GET /api/profile/me/bikes` |

No se guardan ni la matrícula ni el bastidor: si llegan, 400 `plate is not allowed`.

**La moto del guía.** Una experiencia puede indicar con qué moto guía su anfitrión (`guideBikeId`), y una salida puede llevar otra ese día; si no, hereda la de su experiencia. Tiene que ser una moto **activa, pública y del usuario de ese anfitrión** (400 si no). Las experiencias y las salidas la devuelven como `guideBike` (marca, modelo, tipo, cc, cv, carnet y portada), y `GET /api/hosts/:id` trae el garaje del anfitrión (`bikes`). Así el rider sabe con qué moto le guía.

Mientras sea la moto del guía de una **experiencia activa** o de una **salida futura programada**, no se puede eliminar, desactivar ni hacer privada: 409 `Bike is the guide bike of an active experience or an upcoming departure`.

El garaje se elimina y se restaura en cascada con su usuario, fotos incluidas.

### Reglas de los admins

- Un admin no puede quitarse el rol, desactivarse ni eliminarse a sí mismo (409).
- La plataforma nunca se queda sin un admin activo: quitar el rol, desactivar o eliminar al último da 409 `There must be at least one active admin`.

## Seguridad (Helmet)

<details>
<summary><b>Ver las cabeceras que se añaden</b></summary>

Configurado en `src/config/helmet.js`. Añade cabeceras de seguridad a todas las respuestas.

**Protección contra clickjacking** (doble capa):

| Cabecera                                          | Para qué                                            |
|---------------------------------------------------|-----------------------------------------------------|
| `Content-Security-Policy: frame-ancestors 'none'` | Impide incrustar la API en un `<iframe>` (navegadores modernos) |
| `X-Frame-Options: DENY`                           | Lo mismo para navegadores antiguos                  |

Además Helmet oculta `X-Powered-By` y añade `X-Content-Type-Options: nosniff`, `Referrer-Policy`, etc.

Solo en `production`: se activan `Strict-Transport-Security` (HSTS) y `upgrade-insecure-requests`, que requieren HTTPS.

Las contraseñas se guardan con Argon2id (19 MiB, 2 pasadas, 1 hilo: los mínimos de OWASP). `passwordHash` y `tokenVersion` están marcados con `select: false` en el modelo: no salen en ninguna consulta. Ver [Autenticación y autorización](#autenticación-y-autorización).

</details>

## Producción con HTTPS

La API no sirve HTTPS ella misma: lo termina un proxy delante (Nginx, Caddy o el de tu hosting), que le pasa la petición por HTTP con los datos originales en las cabeceras `X-Forwarded-*`.

**Dónde viven el panel y la API.** Es la decisión que más pesa, por la cookie de sesión:

| Montaje | Ejemplo | Qué implica |
|---|---|---|
| **Mismo origen (recomendado)** | `https://routly.com` sirve el panel y reenvía `/api` a la API | Igual que el proxy de desarrollo del panel. Sin CORS, `SameSite=Strict` funciona y el panel usa `apiUrl: '/api'` |
| Subdominios | `https://app.routly.com` y `https://api.routly.com` | Mismo sitio: `SameSite=Strict` sigue funcionando. Son orígenes distintos: CORS con credenciales y `CORS_ORIGIN=https://app.routly.com`, y en el panel la URL completa en `apiUrl` |
| Dominios distintos | `routly.vercel.app` y `routly-api.onrender.com` | **No soportado**: haría falta `SameSite=None` y un token CSRF, y los navegadores bloquean cada vez más las cookies de terceros |

**Ejemplo con Nginx** (mismo origen; el panel compilado en `/var/www/routly`):

```nginx
server {
  listen 80;
  server_name routly.com;
  return 301 https://$host$request_uri;
}

server {
  listen 443 ssl;
  server_name routly.com;
  ssl_certificate     /etc/letsencrypt/live/routly.com/fullchain.pem;
  ssl_certificate_key /etc/letsencrypt/live/routly.com/privkey.pem;

  root /var/www/routly;
  location / {
    try_files $uri $uri/ /index.html;
  }

  location /api/ {
    proxy_pass http://127.0.0.1:3000;
    proxy_set_header Host $host;
    proxy_set_header X-Forwarded-For $proxy_add_x_forwarded_for;
    proxy_set_header X-Forwarded-Proto $scheme;
    proxy_set_header X-Forwarded-Host $host;
  }
}
```

Con Caddy basta con `reverse_proxy /api/* 127.0.0.1:3000`: pide el certificado y pone las cabeceras solo.

**Antes de publicar:**

- `NODE_ENV=production` y `TRUST_PROXY=1` (uno por cada proxy delante).
- `AUTH_JWKS_URL` con la URL del JWKS de auth en producción (con `https://` si va por fuera de la máquina).
- `COOKIE_SECURE` sin definir o en `true`: la cookie pasa a `__Secure-routly_session`.
- `CORS_ORIGIN` con el origen `https://` del panel, si no está en el mismo origen.
- El proxy redirige HTTP a HTTPS. HSTS lo pone Helmet en producción.
- `MONGODB_URI` de la base de datos de producción, con usuario y contraseña.

**Si crece.** Con varias instancias de la API, el JWT no depende de ninguna (cada una guarda su copia del JWKS) y la lista negra ya está en Mongo, compartida. El login, el refresh y su límite de intentos son cosa del servicio de auth.

## Logs (Morgan)

<details>
<summary><b>Ver dónde y cómo se registran las peticiones</b></summary>

Configurado en `src/config/morgan.js`. Cada petición se registra en:

| Destino           | Contenido                 | Formato                                               |
|-------------------|---------------------------|-------------------------------------------------------|
| Consola           | Todas las peticiones      | `dev` (con color) en desarrollo, `combined` en producción |
| `logs/access.log` | Todas las peticiones      | `combined` + tiempo de respuesta                      |
| `logs/error.log`  | Solo respuestas 4xx y 5xx | `combined` + tiempo de respuesta                      |

- La carpeta `logs/` se crea automáticamente al arrancar y está en `.gitignore`.
- Los archivos se abren en modo *append*: no se pierden al reiniciar el servidor.
- En producción no se registran las peticiones a `/health`.

</details>

## Cómo añadir un recurso

Por ejemplo, `reviews`. Cada paso copia el patrón de una colección que ya existe:

1. **Modelo** en `models/review.model.js`, con `statusPlugin`, `slugPlugin` y `softDeletePlugin` (ver `category.model.js`). Las relaciones, con `ref` y un virtual para el `populate`.
2. **Esquemas de Zod** en `schemas/review.schema.js`, con `z.strictObject` y los límites que exporta el modelo (`REVIEW_LIMITS`). En el PATCH, `cannotChange()` para los campos fijos y `clearable()` para los opcionales que se pueden vaciar.
3. **Repositorio**, **service** y **controlador**, uno por archivo y con las mismas funciones que los de `routes`. Si el modelo tiene relaciones, el repositorio añade `findPlainById` (sin `populate`) y su `updateById` usa `toUpdate(data)`. En el service: `findCurrent` antes de escribir, `getById` para responder, `assertReference` para las referencias, `assertNoDependents` para los dependientes y `assertNotTaken` para los valores únicos (`services/references.js`).
4. **Rutas** en `routes/review.routes.js`. Las fijas (`/actives`, `/inactives`, `/deleted`, `/slug/:slug`) van antes de `/:id`. **Permisos:** `adminOnly` en `/inactives`, `/deleted` y las escrituras de admin; si un usuario puede tocar las suyas, `authenticate` o `hostOrAdmin` en la ruta y, en el service, la comprobación de propiedad con un helper de `utils/access.js` (las escrituras reciben el `actor`, `req.user`).
5. **Registro** en `app.js` (`createApp`): `app.use("/api/reviews", reviewRoutes)`, antes de `notFoundHandler`.
6. **Documentación:** una entrada más en `RESOURCES`, en `docs/openapi.js`, con su `access` (quién lee y quién escribe). Los endpoints, los cuerpos, los candados y los 401/403 se generan solos, y `docs.test.js` comprueba que coinciden con las rutas.
7. **Imágenes:** si tiene, `review: Review` en `IMAGE_OWNERS`, y la cascada en su service (`imageService.removeByOwner` y `restoreByOwner`).
8. Si el panel va a llamar con métodos nuevos, revisa `methods` en `config/cors.js`.

<p align="right"><a href="#top">Volver arriba</a></p>
