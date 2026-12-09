<a id="top"></a>

<img src="../docs/assets/banner-auth.svg" alt="Routly Auth. Registro, login y sesiones con RS256 y JWKS." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-1b7a4e?style=flat-square&labelColor=0c2419&logo=nodedotjs&logoColor=c6f04d" alt="Node.js 20.19+">
  <img src="https://img.shields.io/badge/Express-5.3-1b7a4e?style=flat-square&labelColor=0c2419&logo=express&logoColor=c6f04d" alt="Express 5.3">
  <img src="https://img.shields.io/badge/JWT-RS256_+_JWKS-1b7a4e?style=flat-square&labelColor=0c2419&logo=jsonwebtokens&logoColor=c6f04d" alt="JWT RS256 con JWKS">
  <img src="https://img.shields.io/badge/argon2-id-1b7a4e?style=flat-square&labelColor=0c2419" alt="Contraseñas con argon2">
  <img src="https://img.shields.io/badge/Mongoose-9.12-1b7a4e?style=flat-square&labelColor=0c2419&logo=mongodb&logoColor=c6f04d" alt="Mongoose 9.12">
  <img src="https://img.shields.io/badge/OpenAPI-3-1b7a4e?style=flat-square&labelColor=0c2419&logo=swagger&logoColor=c6f04d" alt="OpenAPI 3">
</p>

El servicio de autenticación de Routly: registro, login y sesiones. **Es el único que conoce las contraseñas y el único que firma tokens.** La API, la IA y la gateway solo los comprueban, con su clave pública (JWKS), sin ningún secreto compartido.

Usa la misma base de datos que la API (`moto_routes`). Los usuarios y los roles son de la API; este servicio solo escribe la contraseña (`passwordHash`), `tokenVersion`, el alta del registro y sus colecciones `sessions` y `revokedtokens`.

Forma parte del monorepo de Routly. La visión general del proyecto está en el [README de la raíz](../README.md), quien comprueba los tokens en la [API](../moto-routes-api/README.md#autenticación-y-autorización) y en la [API gateway](../moto-routes-gateway/README.md#el-token-en-la-puerta), y quienes abren sesión en la [web pública](../moto-routes-web/README.md) y el [panel](../moto-routes-dashboard/README.md).

## Contenido

- [Lenguaje y librerías](#lenguaje-y-librerías)
- [Requisitos](#requisitos) · [Arrancar](#arrancar) · [Comandos](#comandos) · [Variables de entorno](#variables-de-entorno)
- [Arquitectura](#arquitectura) · [Estructura del proyecto](#estructura-del-proyecto)
- [Endpoints](#endpoints) · [Cómo funcionan los tokens](#cómo-funcionan-los-tokens) · [Las sesiones](#las-sesiones) · [Comprobarlos desde otro servicio](#comprobarlos-desde-otro-servicio) · [Cerrar sesiones](#cerrar-sesiones)
- [Errores](#errores) · [Seguridad](#seguridad) · [Rotar la clave](#rotar-la-clave)
- [Tests](#tests) · [Limitaciones conocidas](#limitaciones-conocidas)

## Lenguaje y librerías

**JavaScript** con módulos ES (`"type": "module"`), sin TypeScript, con el mismo stack que la API.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Express](https://expressjs.com) | 5.3 | Servidor HTTP |
| [jose](https://github.com/panva/jose) | 6.2 | Firmar y comprobar los JWT (RS256) y publicar el JWKS |
| [argon2](https://github.com/ranisalt/node-argon2) | 0.45 | El hash de las contraseñas (argon2id) |
| [Mongoose](https://mongoosejs.com) | 9.12 | MongoDB: usuarios, roles, perfiles, `sessions` y `revokedtokens` |
| [Zod](https://zod.dev) | 4.6 | Valida la configuración y los body |
| [Helmet](https://helmetjs.github.io) | 8.3 | Cabeceras de seguridad (sin iframes) |
| [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit) | 8.7 | Límite de intentos en login, registro y refresh |
| [cors](https://github.com/expressjs/cors) | 2.8 | CORS con los orígenes del panel y la web |
| [swagger-ui-express](https://github.com/scottie1984/swagger-ui-express) | 5.0 | La documentación en `/auth/docs` (fuera de producción) |
| [Morgan](https://github.com/expressjs/morgan) | 1.12 | Registro de peticiones, sin cabeceras |
| `node:test` | Node 20+ | Tests, sin librerías de fuera |

## Requisitos

- Node.js 20.19 o superior
- MongoDB en marcha como replica set (`?replicaSet=rs0`, igual que la API), con los roles del seed de la API (`npm run seed` en la raíz)

## Arrancar

```bash
cd moto-routes-auth
npm install
copy .env.example .env      # en Linux o macOS: cp .env.example .env
npm run keys                # crea keys/private.pem (una vez; no se sube)
npm run dev
```

Desde la raíz, `npm run dev` lo arranca con lo demás (y crea la clave si falta), y `npm test -- auth` pasa sus tests. Va primero en el arranque, porque los demás dependen de él para la sesión.

Swagger: http://localhost:3002/auth/docs (solo fuera de producción).

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en el puerto 3002; nodemon lo reinicia al guardar `src/` o el `.env` |
| `npm start` | El servidor tal cual (producción) |
| `npm run keys` | Crea la clave RSA en `keys/private.pem` y `keys/public.pem`. Con `-- --force`, una nueva (ver [Rotar la clave](#rotar-la-clave)) |
| `npm test` | Los tests con `node --test`, con repositorios en memoria |

## Variables de entorno

Todas están comentadas en [`.env.example`](.env.example) y se comprueban con Zod al arrancar (`src/config/env.js`).

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `PORT` | `3002` | Puerto del servicio |
| `TRUST_PROXY` | `1` | Proxies delante. Con la gateway hace falta: el límite de intentos cuenta la IP real y el CSRF acepta `https://routly.localhost:4000`. 0 si nadie va delante |
| `MONGODB_URI` | `mongodb://localhost:27017/moto_routes?replicaSet=rs0` | La misma base de datos que la API |
| `CORS_ORIGIN` | el panel y la web (en `localhost` y por la gateway) | Orígenes permitidos, separados por comas: CORS y la comprobación CSRF |
| `JWT_ISSUER`, `JWT_AUDIENCE` | `routly-auth`, `routly` | Quién firma y para quién. La API, la IA y la gateway comprueban los dos |
| `ACCESS_TOKEN_TTL` | `15m` | Vida del token de acceso (`900`, `15m`, `1h`...) |
| `REFRESH_TOKEN_TTL` | `7d` | Vida del refresh |
| `JWT_PRIVATE_KEY_FILE` | `keys/private.pem` | La clave privada, en un archivo (desarrollo) |
| `JWT_PRIVATE_KEY` | vacía | La clave privada en PEM con `\n` escapados (mejor en producción) |
| `JWT_PREVIOUS_PUBLIC_KEY_FILE` | vacía | Al rotar: la pública anterior, para que sus tokens valgan hasta caducar |
| `COOKIE_SECURE` | `true` en producción | Cookies `Secure` (y con prefijo `__Secure-`). En producción no puede ser `false` |
| `COOKIE_SAMESITE` | `strict` | `strict` o `lax` |
| `TOKEN_IN_BODY` | sí, salvo en producción | El token de acceso también en el body, para Swagger y Postman |

## Arquitectura

Como en la API:

```
routes/auth.routes.js (URL, límites, authenticate y Zod)  →  controllers/auth.controller.js (cookies y respuesta)  →  services/ (la lógica)  →  repositories/ (MongoDB)
```

- `routes/auth.routes.js` solo cablea: URL, límite de intentos, `authenticate` y validación.
- `controllers/auth.controller.js` (`createAuthController({ auth, tokens, config })`) lee la petición, pone o borra las cookies y responde.
- `services/auth.service.js` (registro, login, refresh, logout, cambiar la contraseña) y `services/token.service.js` (firmar, comprobar y el JWKS) tienen la lógica y no saben de HTTP.
- `repositories/` habla con MongoDB.

`app.js` exporta `createApp({ config, keys, repositories, now })`: todo lo de fuera llega por parámetro (la configuración, las claves, el acceso a datos y el reloj). Así los tests usan repositorios en memoria y un reloj que se adelanta, y prueban la misma app que se ejecuta.

## Estructura del proyecto

```
moto-routes-auth/
├── keys/                      La clave RSA (npm run keys). En .gitignore: nunca se sube
├── scripts/generate-keys.js   npm run keys
└── src/
    ├── server.js              Lee la config y las claves, conecta a MongoDB y arranca
    ├── app.js                 createApp({ config, keys, repositories, now })
    ├── config/
    │   ├── env.js             La configuración del .env, con Zod (y parseDuration: 15m, 7d...)
    │   └── keys.js            Carga las claves (archivo o variable), RSA de 2048 bits o más, y el kid
    ├── routes/auth.routes.js  Los endpoints de /auth
    ├── controllers/auth.controller.js
    ├── services/
    │   ├── auth.service.js    Registro, login, refresh con familias, logout y contraseña
    │   └── token.service.js   Firmar y comprobar tokens RS256 y el JWKS
    ├── repositories/index.js  Usuarios, roles, perfiles, sesiones y tokens revocados en MongoDB
    ├── models/                user, role y profile (de la API), session y revokedToken (de este servicio)
    ├── schemas/auth.schema.js Los body con Zod
    ├── middlewares/           authenticate, checkOrigin (CSRF), rateLimit, validate y errorHandler
    ├── docs/openapi.js        La documentación de Swagger
    ├── utils/                 Cookies, errores HTTP, contraseñas (argon2) y slugify
    └── testing/               Repositorios en memoria y la app de los tests
```

## Endpoints

Los errores tienen el formato de la API (`{ statusCode, error, message, code?, details? }`).

| Método y ruta | Qué hace |
| --- | --- |
| `POST /auth/register` | Crea la cuenta (siempre rider, con su perfil vacío) y abre sesión. `{ name, email, password }`. 201 |
| `POST /auth/login` | Abre sesión. `{ email, password }`. El mismo 401 si el correo no existe, la contraseña no es o la cuenta está desactivada |
| `POST /auth/refresh` | Con la cookie `routly_refresh`: la cambia por otra y da un token de acceso nuevo. 401 si no vale (y borra las cookies) |
| `POST /auth/logout` | Cierra esta sesión. Vale con el refresh, con el token de acceso o con los dos, así que se puede salir con el de acceso caducado. 204 |
| `POST /auth/logout-all` | Cierra todas las sesiones del usuario. 204 |
| `GET /auth/me` | `{ id, name, email, role }` |
| `PATCH /auth/password` | `{ currentPassword, newPassword }`. Cierra las demás sesiones y renueva esta |
| `GET /auth/.well-known/jwks.json` | La clave pública (JWKS) |
| `GET /auth/health` (y `/health`) | `{ ok: true }` |

Una sesión responde `{ tokenType, expiresIn, refreshExpiresIn, user }` (`refreshExpiresIn`: los segundos que se puede renovar con `/auth/refresh`) y deja dos cookies. El token de acceso va también en el body (`token`) fuera de producción, para Swagger y Postman (`TOKEN_IN_BODY`).

## Cómo funcionan los tokens

Hay dos, cada uno en su cookie httpOnly:

| | Token de acceso | Refresh |
|---|---|---|
| Qué es | JWT **RS256** | 32 bytes aleatorios |
| Dura | 15 min | 7 días |
| Cookie | `routly_session`, `Path=/` (llega a `/api`, `/ai` y `/auth` desde el mismo origen) | `routly_refresh`, `Path=/auth` (solo lo ve este servicio) |
| También en | `Authorization: Bearer` | Nunca fuera de la cookie |
| En la base de datos | Nada (solo su `jti` si se revoca) | Solo su hash, en `sessions` |

El token de acceso lleva `sub`, `role`, `tv` (tokenVersion), `sid` (la sesión), `jti`, `iss: routly-auth`, `aud: routly`, `iat` y `exp`, y en la cabecera el `kid` de la clave. Sin correo ni nombre: un JWT se lee sin clave.

### Las sesiones

Cada uso del refresh lo gasta y emite el siguiente de la misma familia. Si llega uno ya gastado (pasados 10 s de gracia para dos pestañas a la vez), alguien lo ha copiado: se cierran todas las sesiones del usuario.

Cada documento de `sessions` guarda `tokenHash`, `userId`, `familyId`, `expiresAt` y un `status`:

| `status` | Cuándo | Fecha |
|---|---|---|
| `active` | Recién emitido: se puede gastar una vez | `createdAt` |
| `used` | Gastado en `/auth/refresh`; ya hay otro `active` en su familia | `usedAt` |
| `revoked` | Cerrado: logout, cerrar todas, usuario desactivado o reutilización detectada | `revokedAt` |

Solo vale un refresh `active` y sin caducar. Un `revoked` es un 401 sin más; un `used` fuera de la gracia es la señal de robo. Los documentos no se borran al cerrar sesión: el índice TTL los quita al llegar a `expiresAt`.

### Comprobarlos desde otro servicio

Con la clave pública del JWKS, sin ningún secreto compartido:

```js
import { createRemoteJWKSet, jwtVerify } from "jose";

const jwks = createRemoteJWKSet(new URL("http://localhost:3002/auth/.well-known/jwks.json"));
const { payload } = await jwtVerify(token, jwks, { algorithms: ["RS256"], issuer: "routly-auth", audience: "routly" });
```

`jose` guarda el JWKS en caché y no lo vuelve a pedir más de una vez cada 30 s aunque lleguen `kid` desconocidos. Quien comprueba tiene que fijar siempre el algoritmo, `iss` y `aud`.

**Quién lo usa**:

| Quién | Cómo |
|---|---|
| La API | Comprueba así cada token (`AUTH_JWKS_URL` en su `.env`), y además la lista negra de `jti` y `tokenVersion`. Ya no tiene login propio |
| La gateway | Comprueba que es auténtico en la puerta, sin mirar la base de datos |
| El panel y la web | Llaman a `/auth` por su proxy (o la gateway). Con un 401 y la sesión abierta, piden otro token a `/auth/refresh` y repiten la petición |

Para los frontales vale tanto `TOKEN_EXPIRED` como un 401 sin `code`: la cookie del token dura lo mismo que él, así que al caducar el navegador la tira y la petición llega sin token.

### Cerrar sesiones

Subir `tokenVersion` del usuario invalida sus tokens de acceso (la API lo mira en cada petición) y sus refresh. Lo hacen:

- `POST /auth/logout-all` y el cambio de contraseña.
- Un refresh reutilizado (la señal de robo).
- Desde la API, desactivar o eliminar un usuario.

## Errores

| Caso | Respuesta |
|---|---|
| Body que no vale | 400 con `details` (de Zod) |
| Correo o contraseña que no son, o cuenta desactivada | 401 `Invalid email or password`, siempre el mismo |
| Sin token, o refresh que no vale | 401 |
| Token de acceso caducado | 401 `TOKEN_EXPIRED`: el frontal renueva con `/auth/refresh` |
| Token con firma mala, otro emisor o audiencia | 401 `TOKEN_INVALID`: el frontal cierra la sesión |
| `Origin` de fuera en un POST o PATCH | 403 |
| Demasiados intentos | 429 `Too many attempts, please try again later` |

## Seguridad

- **La clave privada nunca se sube** (`keys/` está en `.gitignore`), nunca se loguea y en producción llega por `JWT_PRIVATE_KEY`. Tiene que ser RSA de 2048 bits o más, si no, no arranca.
- **Solo RS256**: ni `alg: none` ni HS256 (el ataque de firmar con la clave pública como secreto). La clave sale siempre del JWKS propio, nunca de lo que diga el token (`jku`, `jwk`).
- **CSRF**: cualquier POST o PATCH con una cabecera `Origin` de fuera es un 403, y las cookies son `SameSite=strict`.
- **Límite de intentos**: login 10 fallos por IP y 5 por correo cada 15 min (quien entra bien no gasta intentos), registro 10 por IP y refresh 60 por IP.
- **Contraseñas con argon2id** con los parámetros mínimos de OWASP (19 MiB, 2 pasadas, 1 hilo), los mismos que la API (`utils/passwd.js` está copiado allí). Los hashes con otros parámetros se rehacen solos en el login. El mismo 401 tanto si el correo no existe como si la contraseña no es.
- **Sin caché ni logs de tokens**: las respuestas con tokens llevan `Cache-Control: no-store`, y morgan no escribe cabeceras (ni `Cookie` ni `Authorization`).
- **Al abrir sesión se borra la cookie vieja de la API** (`Path=/api`), que si no taparía a la nueva.
- **En producción**: cookies `__Secure-` y `Secure` obligatorias, sin token en el body y sin Swagger.

## Rotar la clave

1. Copia `keys/public.pem` a `keys/previous-public.pem` y pon `JWT_PREVIOUS_PUBLIC_KEY_FILE=keys/previous-public.pem`.
2. `npm run keys -- --force` y reinicia: los tokens nuevos llevan el `kid` nuevo, y los de antes siguen valiendo porque su clave sigue en el JWKS.
3. Pasados 15 min (lo que dura un token de acceso), quita `JWT_PREVIOUS_PUBLIC_KEY_FILE`.

Si la clave se ha filtrado, sáltate el paso 1: los tokens firmados con ella (también los que haya fabricado quien la tenga) dejan de valer al momento, y los usuarios siguen dentro gracias al refresh.

## Tests

```bash
npm test
```

Sin red ni MongoDB: los repositorios se cambian por unos en memoria (`src/testing/`) y las claves se generan al vuelo. Para probar además los repositorios de verdad contra MongoDB (crea una base de datos temporal y la borra al acabar):

```bash
TEST_MONGODB_URI=mongodb://localhost:27017 npm test
# PowerShell: $env:TEST_MONGODB_URI="mongodb://localhost:27017"; npm test
```

| Test | Qué prueba |
|---|---|
| `app.test.js` | La salud, el JWKS (que se puede cachear y valida los tokens como la API), el 404, el JSON mal formado (400) o enorme (413), las cabeceras de helmet y Swagger solo fuera de producción |
| `config/env.test.js` | La configuración y las duraciones (`900`, `15m`, `7d`) |
| `config/keys.test.js` | Solo la parte pública en el JWKS, el `kid` como huella de la clave, rechazar las cortas o que no son RSA y la pública anterior al rotar |
| `services/token.test.js` | Firmar y comprobar: caducado (`TOKEN_EXPIRED`, con 30 s de margen), HS256 con la clave pública, otra clave con nuestro `kid`, una clave dentro del token, otro emisor o audiencia, un payload tocado y los refresh guardados como hash |
| `routes/auth.test.js` | Cada endpoint: registro, login, refresh (rotación, gracia de 10 s y reutilización), logout con el token caducado, cerrar todas, cambiar la contraseña y `/me` |
| `routes/security.test.js` | El CSRF por `Origin` (también en producción), el límite por correo, borrar la cookie vieja de la API, las cookies `__Secure-` en producción y `no-store` |
| `repositories/mongo.test.js` | Los repositorios contra MongoDB de verdad (solo con `TEST_MONGODB_URI`) |

## Limitaciones conocidas

- **Sin verificar el correo ni recuperar la contraseña**: el registro abre sesión al momento y no hay "he olvidado mi contraseña".
- **Comparte base de datos con la API**: los usuarios y los roles son suyos, así que los dos tienen que ir con la misma versión de esos modelos.
- **El límite de intentos vive en memoria**: con dos instancias del servicio, cada una lleva su cuenta.

<p align="right"><a href="#top">Volver arriba</a></p>
