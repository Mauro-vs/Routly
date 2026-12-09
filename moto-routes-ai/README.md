<a id="top"></a>

<img src="../docs/assets/banner-ai.svg" alt="Routly IA. Textos, tiempo, paradas y chatbot con datos reales." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Node.js-20.19%2B-1b7a4e?style=flat-square&labelColor=0c2419&logo=nodedotjs&logoColor=c6f04d" alt="Node.js 20.19+">
  <img src="https://img.shields.io/badge/Express-5.3-1b7a4e?style=flat-square&labelColor=0c2419&logo=express&logoColor=c6f04d" alt="Express 5.3">
  <img src="https://img.shields.io/badge/Zod-4.6-1b7a4e?style=flat-square&labelColor=0c2419&logo=zod&logoColor=c6f04d" alt="Zod 4.6">
  <img src="https://img.shields.io/badge/IA-Groq_·_Gemini_·_OpenRouter-1b7a4e?style=flat-square&labelColor=0c2419" alt="IA con Groq, Gemini u OpenRouter">
  <img src="https://img.shields.io/badge/sin_base_de_datos-solo_%2Fapi%2Fshop-1b7a4e?style=flat-square&labelColor=0c2419" alt="Sin base de datos: solo lee /api/shop">
  <img src="https://img.shields.io/badge/tests-94_node:test-1b7a4e?style=flat-square&labelColor=0c2419" alt="94 tests con node:test">
</p>

El servidor de IA de Routly. Añade a la web pública textos generados con IA, el tiempo y las paradas de cada ruta, el mapa del recorrido, el resumen de las opiniones y un chatbot. **No tiene base de datos ni toca MongoDB**: lee los datos de la parte pública de la API (`/api/shop`), como cualquier visitante.

La IA solo redacta con datos reales (los de la API, el tiempo de Open-Meteo y los sitios de OpenStreetMap) y no se inventa sitios, precios ni servicios. Lo que la web enseña como **Routly IA** en el detalle de una experiencia, el resumen de opiniones y el chat salen de aquí.

Forma parte del monorepo de Routly. La visión general del proyecto está en el [README de la raíz](../README.md), los datos que lee en la [API](../moto-routes-api/README.md) y quien lo pinta en la [web pública](../moto-routes-web/README.md). En producción se llega a él por la [API gateway](../moto-routes-gateway/README.md).

## Contenido

- [Lenguaje y librerías](#lenguaje-y-librerías)
- [Requisitos](#requisitos) · [Arrancar](#arrancar) · [Comandos](#comandos) · [Variables de entorno](#variables-de-entorno)
- [Arquitectura](#arquitectura) · [Estructura del proyecto](#estructura-del-proyecto)
- [Endpoints](#endpoints) · [Los textos IA del detalle](#los-textos-ia-del-detalle) · [El tiempo, las paradas y el mapa](#el-tiempo-las-paradas-y-el-mapa) · [El resumen de opiniones](#el-resumen-de-opiniones) · [El chatbot](#el-chatbot)
- [Caché](#caché) · [Errores](#errores) · [Seguridad y límites](#seguridad-y-límites)
- [Tests](#tests) · [Limitaciones conocidas](#limitaciones-conocidas)

## Lenguaje y librerías

**JavaScript** con módulos ES (`"type": "module"`), sin TypeScript, igual que la API. Sin SDK de ningún proveedor de IA: los tres hablan la API de OpenAI y basta con `fetch`.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Express](https://expressjs.com) | 5.3 | Servidor HTTP. Con Express 5 los errores de las funciones `async` llegan solos al manejador de errores |
| [Zod](https://zod.dev) | 4.6 | Valida la configuración, las peticiones, los argumentos que pide el modelo en el chat y el JSON que devuelve la IA |
| [Helmet](https://helmetjs.github.io) | 8.3 | Cabeceras de seguridad |
| [express-rate-limit](https://github.com/express-rate-limit/express-rate-limit) | 8.7 | Límites por IP en el chat y en lo que gasta IA |
| [Morgan](https://github.com/expressjs/morgan) | 1.12 | Registro de peticiones (no en los tests) |
| [dotenv](https://github.com/motdotla/dotenv) | 18 | Lee el `.env` |
| nodemon | 3.1 | Reinicia el servidor al guardar (solo en desarrollo) |
| `node:test` | Node 20+ | Tests, sin librerías de fuera |

Y los servicios de fuera, todos gratis:

| Servicio | Para qué | Clave |
|---|---|---|
| [Groq](https://console.groq.com) (por defecto), [Gemini](https://aistudio.google.com) u [OpenRouter](https://openrouter.ai) | La IA: GPT-OSS 120B y Qwen de reserva en Groq | `AI_API_KEY`, gratis y sin tarjeta |
| [Open-Meteo](https://open-meteo.com) | Previsión, histórico y geocodificador | No |
| [Geoapify](https://www.geoapify.com) | Restaurantes, miradores y gasolineras (OpenStreetMap) | `GEOAPIFY_API_KEY`, opcional |
| [Photon](https://photon.komoot.io) y [Overpass](https://overpass-api.de) | Lo mismo, sin clave, de reserva | No |
| [OSRM](https://project-osrm.org) | El recorrido por carretera | No |

## Requisitos

- Node.js 20.19 o superior (probado con 22 y 24)
- La API en marcha en `http://localhost:3000` (`ROUTLY_API_URL`), con su seed cargado
- Una clave gratuita de IA para los textos y el chat. Sin ella arranca igual: el tiempo, las paradas y el mapa funcionan

## Arrancar

```bash
cd moto-routes-ai
npm install
copy .env.example .env      # en Linux o macOS: cp .env.example .env
npm run dev
```

Sin `AI_API_KEY` arranca igual: `GET /health` responde `{ "ok": true, "ai": false }` y lo que usa IA responde 503. La API de Routly tiene que estar en marcha (`ROUTLY_API_URL`).

Desde la raíz, `npm run dev` lo arranca con los demás servicios y `npm test -- ai` pasa sus tests.

Los restaurantes, miradores y gasolineras del mapa salen de OpenStreetMap. Con `GEOAPIFY_API_KEY` (gratis en https://myprojects.geoapify.com, 3000 peticiones al día y sin tarjeta) salen de Geoapify, que responde siempre; sin ella, de Photon y Overpass, que no piden clave pero a menudo no responden.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo en el puerto 3001; nodemon lo reinicia al guardar `src/` o el `.env` |
| `npm start` | El servidor tal cual (producción) |
| `npm test` | Los tests con `node --test`, sin red ni MongoDB |

## Variables de entorno

Todas están comentadas en [`.env.example`](.env.example) y se comprueban con Zod al arrancar (`src/config/env.js`): si una no vale, el servidor no arranca y dice cuál.

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `PORT` | `3001` | Puerto del servidor |
| `TRUST_PROXY` | `1` | Proxies delante (1 con la gateway), para que el límite de peticiones cuente la IP real. 0 si nadie va delante |
| `ROUTLY_API_URL` | `http://localhost:3000/api` | La API. Solo se usa `/api/shop` |
| `UPSTREAM_TIMEOUT_MS` | `10000` | Lo que se espera a la API, a Open-Meteo y a OpenStreetMap |
| `AI_PROVIDER` | `groq` | `groq`, `gemini` u `openrouter` |
| `AI_API_KEY` | vacía | La clave del proveedor. Vacía: los textos IA y el chat responden 503 |
| `AI_MODELS` | los del proveedor | Modelos separados por comas: el primero es el principal y el resto, los de reserva |
| `AI_MODELS_REVIEWS` | los de `AI_MODELS` | Los modelos del resumen de opiniones (mejor el grande) |
| `GEOAPIFY_API_KEY` | vacía | Opcional: los sitios del mapa por Geoapify |
| `AI_TIMEOUT_MS` | `30000` | Lo que se espera a la IA |
| `AI_MAX_TOKENS` | `1200` | Tokens como mucho por respuesta |
| `SITE_URL` | `http://localhost:4300` | La web, para las estadísticas de OpenRouter |

Cambiar de proveedor o de modelo no toca código: con `AI_PROVIDER` se cambia a Gemini u OpenRouter y con `AI_MODELS`, los modelos. Si un modelo está saturado (429) o falla, se prueba el siguiente.

## Arquitectura

Una petición sigue el mismo camino que en la API, con una capa `clients/` en lugar de repositorios: lo que en la API es MongoDB aquí son servicios de fuera.

```
routes/ (URL, límite y Zod)  →  controllers/ (lee req y responde)  →  services/ (la lógica y la caché)  →  clients/ (fetch con tiempo máximo)
```

`app.js` exporta `createApp({ config, fetch })` y crea todo una vez, en este orden: **clients → services → controllers → routers**. No hay variables globales: cada app tiene su caché, y los tests le pasan un `fetch` falso que contesta como la API, la IA u Open-Meteo, así prueban la misma app que se ejecuta. `server.js` solo lee la configuración y escucha.

Reglas:

- **Los services no saben de HTTP** y los controllers no saben de dónde salen los datos.
- **Todo lo de fuera pasa por un client** con su `fetch` y su tiempo máximo: si se cae un servicio, se sabe dónde y responde 502 o 504 con el formato de la API.
- **La IA siempre responde JSON comprobado con Zod**: si no vale, se pide otra vez y, a la segunda, 502. Lo que sobra se recorta y lo que falta hace repetir.
- **Lo que falla y no es imprescindible no tumba la respuesta**: sin tiempo o sin paradas, los textos IA se escriben sin ellos.

## Estructura del proyecto

```
src/
├── server.js              Solo arranca: lee la configuración y escucha
├── app.js                 createApp({ config, fetch }): monta la app (la usan server.js y los tests)
├── config/
│   ├── env.js             La configuración del .env, comprobada con Zod
│   └── helmet.js          Las cabeceras de seguridad
├── clients/               Los servicios de fuera, cada uno con su fetch y su tiempo máximo
│   ├── routly.js          La API de Routly (solo /api/shop)
│   ├── openrouter.js      La IA: Groq, Gemini u OpenRouter (con los modelos de reserva de AI_MODELS)
│   ├── weather.js         Open-Meteo: previsión, histórico y geocodificador
│   ├── geoapify.js        Geoapify Places: los sitios de un tipo alrededor de un punto
│   ├── photon.js          Photon: los sitios más cercanos a un punto (OpenStreetMap, rápido)
│   ├── overpass.js        Overpass: lo mismo, de reserva (más lento, con horario y cocina)
│   └── osrm.js            OSRM: el recorrido por carretera entre varios puntos
├── services/
│   ├── cache.js           Caché en memoria con caducidad y tamaño máximo
│   ├── catalog.service.js La experiencia, sus salidas y sus opiniones (un minuto en caché)
│   ├── places.service.js  Las coordenadas de una ubicación (o las busca)
│   ├── weather.service.js El tiempo de las salidas; weatherCodes.js traduce los códigos
│   ├── stops.service.js   Las paradas de la ruta
│   ├── pois.service.js    De dónde salen los sitios: Geoapify, Photon y, si fallan, Overpass
│   ├── routeMap.service.js El mapa: recorrido y sitios a lo largo
│   ├── facts.js           Los datos que se le pasan a la IA, resumidos
│   ├── insights.service.js Los textos IA del detalle
│   ├── reviewsSummary.service.js El resumen IA de las opiniones
│   └── chat.service.js    El bucle del agente del chatbot
├── tools/index.js         Las herramientas del chatbot (solo lectura)
├── prompts/               Las instrucciones de la IA: textos del detalle, resumen de opiniones y chatbot
├── routes/                Los endpoints de /ai: URL, límite y validación (una línea por endpoint)
├── controllers/           Lo que hace cada endpoint: lee la petición, llama al service y responde
├── schemas/               Zod: peticiones, textos IA y resumen de opiniones
├── middlewares/           Errores (mismo formato que la API), validación y límites por IP
├── utils/                 Errores HTTP, JSON con tiempo máximo, distancias, el JSON de la IA y el streaming (SSE)
└── testing/               Un fetch falso, la app en un puerto libre y datos de ejemplo
```

## Endpoints

Públicos y sin sesión, como la tienda. Responden `{ data }` y los errores con el formato de la API (`{ statusCode, error, message, details? }`).

| Método y ruta | Qué devuelve | IA |
| --- | --- | --- |
| `GET /health` | `{ ok, ai }`: `ai` es `false` si falta la clave de la IA | No |
| `GET /ai/experiences/:slug/insights` | Los textos IA del detalle (ver [abajo](#los-textos-ia-del-detalle)) | Sí |
| `GET /ai/experiences/:slug/weather` | El tiempo de las próximas salidas en el punto de salida | No |
| `GET /ai/experiences/:slug/stops` | Dónde comer, gasolineras y miradores cerca de la salida y de la llegada | No |
| `GET /ai/experiences/:slug/route` | El mapa del detalle: recorrido por carretera y sitios a lo largo | No |
| `GET /ai/experiences/:slug/reviews-summary` | El resumen IA de las opiniones de una experiencia, o `null` | Sí |
| `GET /ai/hosts/:slug/reviews-summary` | Lo mismo para un guía (su ficha) | Sí |
| `POST /ai/chat` | El chatbot, en streaming (`text/event-stream`) | Sí |

### Los textos IA del detalle

`GET /ai/experiences/:slug/insights` devuelve `summary`, `highlights`, `idealFor { level, rider, bike }`, `packing` y `faq [{ question, answer }]`, con el `model` que los ha escrito, `generatedAt` y `basedOn { weather, stops }`.

Es una sola llamada a la IA con los datos de la API, el tiempo y las paradas (si el tiempo o OpenStreetMap fallan, se escribe sin ellos). La IA responde JSON comprobado con Zod: si no vale, se pide otra vez; a la segunda, 502. Sin clave, 503. El prompt está en `src/prompts/insights.prompt.js`: la IA solo redacta con los datos que se le pasan.

### El tiempo, las paradas y el mapa

| Endpoint | Cómo funciona |
|---|---|
| `/weather` | [Open-Meteo](https://open-meteo.com) en el punto de salida: previsión si la salida es dentro de 16 días (`kind: "forecast"`) y, si no, lo que hizo esos días el año pasado (`kind: "reference"`). Cada día con su texto, icono y avisos (`rain`, `cold`, `heat`, `wind`, `storm`) |
| `/stops` | 5 sitios de cada tipo (comer, gasolinera y mirador) cerca de la salida y de la llegada, con distancia y enlace al mapa. Por [Geoapify](https://www.geoapify.com) si hay `GEOAPIFY_API_KEY`, si no por [Photon](https://photon.komoot.io), y si falla, Overpass. En una ruta circular, `end` es `null` |
| `/route` | El recorrido por carretera ([OSRM](https://project-osrm.org)) desde la salida, por los `waypoints` de la ruta y hasta la llegada (`line` en `[lat, lon]`, `distanceKm`, `durationH`), y lo que hay a lo largo (`places`, cada uno con su `kind`): dónde comer a menos de 1,5 km, miradores a menos de 3 y gasolineras a menos de 2, repartidos por el recorrido |

Lo que puede salir mal en el mapa, y qué responde:

- **OSRM falla**: la línea une los puntos en recto (`routed: false`).
- **Los sitios tardan más de 6 s**: `places: null` y `placesStatus: "loading"`. La búsqueda sigue y la web vuelve a pedirlo.
- **Los sitios fallan**: `placesStatus: "unavailable"`.
- **Ruta circular sin puntos de paso**: no tiene `line`.

Las coordenadas salen del detalle de la API. Si una ubicación no las tiene, se busca la ciudad en el geocodificador de Open-Meteo.

### El resumen de opiniones

`GET /ai/experiences/:slug/reviews-summary` y `GET /ai/hosts/:slug/reviews-summary` leen las **100 opiniones más recientes** en la tienda (lo mismo que ve cualquier visitante) y la IA resume qué gusta, qué se puede mejorar y de qué se habla:

| Campo | Qué es |
|---|---|
| `summary` | Un párrafo (800 caracteres como mucho) |
| `pros` | De 1 a 4 puntos a favor |
| `cons` | Hasta 3 puntos a mejorar |
| `topics` | De 1 a 6 temas, cada uno con `name`, `sentiment` (`positive`, `neutral` o `negative`) y `mentions` |
| `basedOn`, `generatedAt`, `model` | Cuántas opiniones ha leído, cuándo y con qué modelo |

- Las opiniones sin comentario cuentan para la nota, pero no se mandan: no hay nada que resumir. **Con menos de 3 con comentario, responde `null`** y la web no enseña el bloque.
- Cada comentario se corta a 600 caracteres antes de mandarlo.
- Usa sus propios modelos si hay `AI_MODELS_REVIEWS` (mejor uno grande), con la misma clave y proveedor.

### El chatbot

`POST /ai/chat` con `{ messages: [{ role: "user" | "assistant", content }], experienceSlug? }`: 20 mensajes de 2.000 caracteres como mucho y el último, del usuario. Responde en streaming (SSE) con estos eventos:

| Evento | Qué lleva |
|---|---|
| `tool` | `{ name, label }`: la herramienta que está usando, para que la web enseñe "Buscando experiencias..." |
| `delta` | `{ text }`: un trozo de la respuesta |
| `done` | `{ model }`: ha terminado |
| `error` | `{ message }`: ha fallado a mitad (si falla antes de empezar, es un 502 en JSON) |

Es un agente con herramientas (*tool calling*): el modelo contesta o pide una herramienta, el servidor la ejecuta y le devuelve el resultado, como mucho 5 rondas por pregunta (la última sin herramientas, para que conteste sí o sí). Todas son de solo lectura (`src/tools/index.js`):

| Herramienta | Qué consulta |
| --- | --- |
| `buscar_experiencias` | `GET /api/shop/experiences` con filtros: texto, categoría, destino, dificultad, fechas, precio y orden |
| `ver_experiencia` | El detalle de una experiencia |
| `ver_salidas` | Sus salidas reservables, con plazas libres |
| `listar_categorias` y `listar_destinos` | Los carruseles de la Home, con los slugs para filtrar |
| `tiempo_experiencia` y `paradas_experiencia` | Lo mismo que `/weather` y `/stops` |

- **Lo que manda el modelo se comprueba con Zod** antes de ejecutar nada. Si algo falla (argumentos que no valen, una experiencia que no existe, un servicio caído), el error vuelve al modelo, no al usuario, para que lo explique o pruebe otra cosa.
- **Con `experienceSlug`** (el chat del detalle), el prompt ya lleva los datos de esa experiencia.
- **El servidor no guarda nada**: el historial lo guarda la web (en `sessionStorage`).
- **El cliente nunca puede mandar el prompt de sistema** (solo mensajes `user` y `assistant`), y si cierra el chat, se deja de pedir a la IA.

## Caché

Todo en memoria (`services/cache.js`), con caducidad y un tamaño máximo. Si el servidor se reinicia, se vuelve a pedir.

| Qué | Cuánto |
|---|---|
| La experiencia y sus salidas (de la API) | 1 minuto |
| La previsión del tiempo | 1 hora |
| Los textos IA y el resumen de opiniones | 24 horas |
| El histórico del tiempo, las paradas y los sitios del mapa | 7 días |
| El recorrido por carretera | 30 días |

La clave de los textos IA lleva un hash de los datos: si cambias la descripción en el panel, la siguiente visita los vuelve a escribir. La del resumen de opiniones lleva un hash de los `_id` y `updatedAt` de las opiniones: una nueva, editada u oculta lo vuelve a escribir. Así, mil visitas a una ficha cuestan una sola llamada a la IA.

## Errores

Con el mismo formato que la API (`{ statusCode, error, message, details? }`), para que la web los trate igual:

| Caso | Respuesta |
|---|---|
| Parámetros o body que no valen | 400 con `details` (de Zod) |
| La experiencia o el guía no existen en la tienda | 404 |
| Sin `AI_API_KEY`, o todos los modelos saturados | 503 en lo que usa IA |
| La IA responde algo que no vale dos veces, o un servicio de fuera falla | 502 |
| Un servicio de fuera no contesta a tiempo | 504 |
| Demasiadas peticiones | 429 |

## Seguridad y límites

- **Sin secretos en la web**: la clave de la IA solo está en el `.env` de este servidor.
- **Sin base de datos y sin sesión**: solo lee lo público. No puede ver nada que no vea un visitante.
- **Límites por IP**: 20 mensajes cada 10 minutos en el chat y 60 peticiones cada 15 minutos en `/ai/experiences` y en los resúmenes de opiniones. La gateway pone además los suyos.
- **El body**, 64 kB como mucho (lo más grande es una conversación del chat).
- **Helmet** y sin `X-Powered-By`.

## Tests

```bash
npm test
```

94 tests. No necesitan red ni MongoDB: un `fetch` falso (`src/testing/`) contesta como la API y los demás servicios.

| Test | Qué prueba |
|---|---|
| `app.test.js` | `/health` con y sin clave, el 404 con el formato de la API, el JSON mal formado (400) y las cabeceras de helmet |
| `config/env.test.js` | La configuración: valores por defecto, proveedores y lo que no arranca |
| `clients/openrouter.test.js` | La clave y los modelos de reserva (saturado → el siguiente), los gratuitos retirados de OpenRouter, Groq y Gemini, y los errores (502 con la clave mal, 503 saturado) |
| `clients/routly.test.js`, `geoapify.test.js`, `photon.test.js` | Las URLs que se piden y cómo se leen las respuestas |
| `routes/insights.test.js` | Los textos IA: el JSON que no vale se pide otra vez, sin clave 503, sin tiempo ni paradas se escriben igual y la caché por hash |
| `routes/experiences.test.js` | El tiempo (previsión o histórico) y las paradas, con sus reservas |
| `routes/routeMap.test.js` | El recorrido, la línea recta si OSRM falla y los sitios que tardan (`loading`) o fallan |
| `routes/reviewsSummary.test.js` | El resumen: `null` con menos de 3 comentarios, a la IA nunca le llega quién escribe, los comentarios recortados, la caché que cambia con una opinión nueva o editada, los guías y `AI_MODELS_REVIEWS` |
| `routes/chat.test.js` | El streaming, las herramientas, los errores que vuelven al modelo, el tope de rondas, el chat del detalle y que no se puede mandar el prompt de sistema |
| `services/cache.test.js`, `weatherCodes.test.js` | La caducidad y el tamaño de la caché, y los códigos del tiempo |

## Limitaciones conocidas

- **La caché es de memoria**: se pierde al reiniciar y no se comparte entre dos instancias del servidor.
- **Los proveedores gratuitos tienen cuota**: con mucho uso, el modelo principal da 429 y contesta el de reserva, más lento.
- **Photon y Overpass a menudo no responden**: sin `GEOAPIFY_API_KEY`, el mapa puede quedarse sin sitios.
- **Los textos IA tardan** la primera vez (hasta ~75 s con un modelo saturado); después salen de la caché.

<p align="right"><a href="#top">Volver arriba</a></p>
