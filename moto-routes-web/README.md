<a id="top"></a>

<img src="../docs/assets/banner-web.svg" alt="Routly Web. Web pública en Angular 20: Home, Shop y detalle." width="100%">

<p align="center">
  <img src="https://img.shields.io/badge/Angular-20.3-1b7a4e?style=flat-square&labelColor=0c2419&logo=angular&logoColor=c6f04d" alt="Angular 20.3">
  <img src="https://img.shields.io/badge/TypeScript-5.9_strict-1b7a4e?style=flat-square&labelColor=0c2419&logo=typescript&logoColor=c6f04d" alt="TypeScript 5.9 strict">
  <img src="https://img.shields.io/badge/zoneless-signals-1b7a4e?style=flat-square&labelColor=0c2419" alt="zoneless signals">
  <img src="https://img.shields.io/badge/AbortController-sin_carreras-1b7a4e?style=flat-square&labelColor=0c2419" alt="AbortController, sin carreras">
  <img src="https://img.shields.io/badge/tests-266_Karma_%2B_Jasmine-1b7a4e?style=flat-square&labelColor=0c2419&logo=jasmine&logoColor=c6f04d" alt="266 tests con Karma y Jasmine">
</p>

La cara pública de Routly, la plataforma de rutas en moto. Aquí un motero sin cuenta encuentra una salida guiada que le encaje (zona, tipo de carretera, anfitrión, fecha y precio) y la elige. Tiene tres pantallas: el **Home**, el **Shop** y el **detalle de una experiencia**. Además, el cliente puede crear su cuenta, entrar y ver **Mi cuenta**.

Está hecha con Angular 20 y lee de **`/api/shop`**, la tienda pública de [`moto-routes-api`](../moto-routes-api/README.md), que no pide sesión. La cuenta del cliente va contra el servicio de auth ([`moto-routes-auth`](../moto-routes-auth/README.md), `/auth`), y su carrito, con la sesión, contra `/api/cart`. El panel de administración es otra aplicación, [`moto-routes-dashboard`](../moto-routes-dashboard/README.md). La visión general del proyecto está en el [README de la raíz](../README.md).

<img src="../docs/screenshots/web-home.jpg" alt="Home de la web pública: el panel de orientación verde con los tipos de carretera, la búsqueda y el hito con el total de experiencias, sobre las curvas de Sa Calobra" width="100%">

## Contenido

- [Lenguajes y librerías](#lenguajes-y-librerías)
- [Requisitos](#requisitos) · [Arrancar el proyecto](#arrancar-el-proyecto) · [Comandos](#comandos) · [Variables de entorno](#variables-de-entorno)
- [Arquitectura](#arquitectura): pantallas, flujo de datos, la URL como estado, peticiones sin carreras, errores, el carrito (con la regla UI/UX), comprar (asistentes, pago con Stripe y entradas) y el check-in del guía
- [Patrones de Angular](#patrones-de-angular)
- [Componentes reutilizables](#componentes-reutilizables)
- [Iconos](#iconos) · [Sistema de diseño](#sistema-de-diseño) · [Tests](#tests)
- [Limitaciones conocidas](#limitaciones-conocidas)

## Lenguajes y librerías

**TypeScript** en modo estricto (sin `any`, tampoco `$any` en las plantillas), plantillas **HTML** de Angular y **CSS** puro con variables. Las mismas versiones que el panel y una sola dependencia más, la de Stripe (para el formulario de pago): el carrusel, los filtros, la búsqueda y la paginación están hechos a mano.

| Librería | Versión | Para qué se usa |
|---|---|---|
| [Angular](https://angular.dev) | 20.3 | Framework. Componentes standalone, signals y sin zone.js |
| [RxJS](https://rxjs.dev) | 7.8 | Solo donde Angular lo exige: `HttpClient`, el interceptor y los parámetros de la URL. El resto usa promesas |
| [Phosphor Icons](https://phosphoricons.com) | 2.1 | Iconos. Solo se empaquetan los que se usan (ver [Iconos](#iconos)) |
| [Stripe.js](https://docs.stripe.com/js) (`@stripe/stripe-js`) | 10.5 | El formulario de pago (Payment Element) y confirmar el pago con Stripe |
| [Onest](https://fontsource.org/fonts/onest) (Fontsource) | 5.3 | Tipografía variable, servida desde la propia web |
| Karma + Jasmine | 6.4 / 5.9 | Tests unitarios |

## Requisitos

- Node.js 20.19 o superior (probado con 24)
- La API en marcha en `http://localhost:3000`, con MongoDB (ver el [README de la API](../moto-routes-api/README.md))

## Arrancar el proyecto

Hacen falta dos terminales: una para la API y otra para la web.

**1. API** (`http://localhost:3000`)

```bash
cd moto-routes-api
npm install
```

Copia `.env.example` a `.env` y ajusta los valores si hace falta. Después:

```bash
npm run seed
```

```bash
npm run dev
```

`npm run seed` borra todas las colecciones y carga los datos de ejemplo: 12 experiencias, 15 salidas (una completa) y sus anfitriones, destinos y fotos. Solo hace falta la primera vez o para empezar de cero.

**2. Web** (`http://localhost:4300`)

```bash
cd moto-routes-web
npm install
```

```bash
npm start
```

El panel puede ir a la vez en otra terminal (`http://localhost:4200`): las dos caras usan la misma API.

## Comandos

| Comando | Qué hace |
|---|---|
| `npm start` | Servidor de desarrollo en el puerto 4300, con recarga automática |
| `npm run build` | Compilación de producción en `dist/` |
| `npm test` | Tests con Karma y Jasmine |
| `npm run icons` | Regenera el registro de iconos (ver [Iconos](#iconos)) |

Para ejecutar los tests una sola vez, sin abrir navegador:

```bash
npx ng test --watch=false --browsers=ChromeHeadless
```

## Variables de entorno

La web se configura en `src/environments/`:

| Archivo | Cuándo se usa |
|---|---|
| `environment.development.ts` | `npm start` |
| `environment.ts` | `npm run build` (producción) |

| Variable | Valor por defecto | Para qué |
|---|---|---|
| `apiUrl` | `/api` | URL base de la API, sin barra final. La web solo usa `${apiUrl}/shop` |
| `apiTimeout` | `10000` | Milisegundos que se espera una respuesta antes de cortar la petición |
| `stripePublishableKey` | `pk_test_…` | La clave **publicable** de Stripe (modo de prueba): es pública y sirve para pintar el formulario de pago. La secreta nunca va en la web: solo en el `.env` del servicio de pagos |

**El proxy de desarrollo.** `npm start` sirve la web con `proxy.conf.json`: las peticiones a `/api` pasan a `http://localhost:3000`, las de `/ai` a `http://localhost:3001`, las de `/auth` al servicio de auth en `http://localhost:3002` y las de `/payments` (`paymentsUrl`) al servicio de pagos en `http://localhost:3003`. Así la web llama a la API desde su propio origen. En producción se hace lo mismo con el servidor web, como con el panel ("Producción con HTTPS" en el README de la API).

## Arquitectura

Organización por features, con las mismas reglas que el panel.

```
src/app/
├── core/                   Lo que existe una sola vez en la aplicación
│   ├── api/                ApiService (todas las peticiones, con AbortSignal), los modelos de /api/shop y ApiError
│   ├── cart/               El carrito: CartService (/api/cart), CartStore y AttendeesStore (un titular por plaza)
│   ├── checkout/           Pagar (/payments): OrderService, PaymentService, StripeService, CheckoutStore
│   │                       y MyOrdersStore (mis compras)
│   ├── profile/            El perfil completo y el documento (ProfileService y ProfileStore)
│   ├── identity/           La validación de DNI, NIE y pasaporte (solo para avisar: decide el servidor)
│   ├── tickets/            Mis entradas, su QR y cambiar el titular (TicketService, MyTicketsStore y TicketQrStore)
│   ├── guide/              El guía: GuideService, HostDeparturesStore y CheckInStore
│   ├── interceptors/       El tiempo de espera de las peticiones
│   └── services/           El tema y el título y la descripción de cada página (SEO)
├── layout/                 La cabecera (fija; transparente sobre la foto del Home) con su menú del móvil, el pie y
│                           el chat (ChatStore)
├── shared/                 Piezas reutilizables, sin lógica de negocio
│   ├── ui/                 Carrusel, búsqueda, filtros, filtros puestos, paginación, foto,
│   │                       dificultad, icono, marca, monograma, hoja de calendario, esqueleto, visor de fotos y carretera cortada
│   └── utils/              Formato de precios, fechas, horas, cifras y plurales, las plazas que quedan y cuánto
│   │                       falta para una salida
├── features/
│   ├── home/               HomeStore, el panel de orientación y una pieza por sección (cifras, tablón,
│   │                       destacadas, carriles, cómo funciona, opiniones, guías y banda final)
│   ├── credits/            /creditos: las fotos con su autor, su página y su licencia
│   ├── shop/               ShopStore, la URL (shop-query.ts), el pórtico de filtros, los
│   │                       filtros finos (columna u hoja del móvil) y la lista de experiencias (lista + tarjeta)
│   ├── experience/         ExperienceStore, la galería, el cartel de la ruta, el itinerario, la taquilla,
│   │                       el guía y su moto, las parecidas (ExperienceExtrasStore) y el bloque
│   │                       Routly IA (AiInsightsStore)
│   ├── reviews/            ReviewsStore (lista, la mía, escribir, fotos y resumen IA) y sus piezas
│   ├── cart/               /carrito en tres pasos: la página y su UI (las líneas, los asistentes, el pago,
│   │                       payment-form y order-summary)
│   ├── guide/              La ficha del guía (GuideStore) y, para el anfitrión, mis salidas, el check-in
│   │                       y el lector de QR
│   ├── account/            Entrar, crear cuenta y Mi cuenta con sus páginas: resumen, datos, documento,
│   │                       compras, entradas (y su QR), seguridad y privacidad
│   └── not-found/          La página 404
├── app.routes.ts           Una ruta por pantalla, cada una cargada al entrar en ella
├── app.config.ts
└── app.component.ts        Saltar al contenido, la cabecera, la página y el pie
```

Reglas:

- `core` son servicios únicos (singletons).
- `shared` no sabe nada de experiencias: sus componentes reciben datos y emiten eventos.
- Una feature no importa de otra (salvo `reviews`, que es una sección que usan el detalle y la ficha del guía). Cada pantalla tiene su store, que vive con la página (se provee en ella) y cancela lo pendiente al salir.
- **El flujo es siempre el mismo: componente → store → `ApiService`.** Un componente nunca pide nada a la API: llama a su store, que pide, guarda el resultado en signals y traduce los errores.
- **Cada componente tiene su carpeta con tres archivos:** `x.component.ts` (la lógica), `x.component.html` (la plantilla) y `x.component.css` (sus estilos). Nada de plantillas ni estilos dentro del `.ts`. Solo va en `styles/` lo que comparten varios componentes.

### Pantallas

| Ruta | Pantalla |
|---|---|
| `/` | **Home.** Una carretera a sangre y, encima, el panel de orientación: una fila por tipo de carretera (con cuántas experiencias tiene) que lleva al Shop filtrado, y la búsqueda. Debajo, cuatro cifras, el tablón de próximas salidas (foto, fecha, recorrido, hora, plazas que quedan y precio), las destacadas en mosaico, los destinos, cómo funciona, los tipos de carretera, tres opiniones, los guías y una banda final. `/#destinos` y `/#guias` llevan a su sección |
| `/creditos` | **Créditos de las fotos**: todas, con su autor, su página y su licencia |
| `/experiencias` | **Shop.** El pórtico de filtros (carretera, destino, guía) y la búsqueda, sobre la foto del tipo de carretera elegido; una columna con la dificultad, el precio y "Solo las que tienen fechas"; el recuento, el orden, los filtros puestos, las tarjetas (categoría, km, recorrido, nota, duración, dificultad, próxima salida con sus plazas y precio) en rejilla o en lista (se recuerda en el navegador) y la paginación. En el móvil, los filtros van en una hoja que sube desde abajo |
| `/experiencias/:slug` | **Detalle.** La galería en mosaico con su visor a pantalla completa, el cartel de la ruta, lo práctico, el itinerario (los km de cada parada son aproximados: se reparten según la distancia entre puntos), el mapa, el anfitrión, la moto del guía, las opiniones, tres experiencias parecidas y la taquilla, fija al bajar: las salidas como billetes (matriz con la fecha, perforación, horario, plazas y precio), cuántas plazas y "Añadir al carrito" (sin sesión, lleva a entrar y vuelve). En el móvil, una barra fija abajo: elegir fecha, añadir al carrito o verlo |
| `/entrar` | **Entrar**, con correo y contraseña. Solo sin sesión (`guestGuard`). Con `?volver=` vuelve a donde iba |
| `/registro` | **Crear cuenta** de rider: nombre, correo y contraseña (8 caracteres con letras y números). Abre la sesión al momento |
| `/mi-cuenta` | **Mi cuenta** (`authGuard`), con su menú (pestañas en el móvil): **resumen** (el perfil completado, lo que falta y la próxima salida), **datos** personales, **documento** (enmascarado, con consentimiento), **compras**, **entradas**, **seguridad** (contraseña y cerrar sesión aquí o en todos) y **privacidad**. El admin no tiene documento, compras ni entradas (`buyerGuard`) |
| `/mi-cuenta/compras/:orderId` | **Una compra**: líneas, pago y entradas con su titular; si sigue sin pagar, "Reanudar pago". Es también la vuelta del banco (3D Secure) |
| `/mi-cuenta/entradas/:ticketId/qr` | **El QR** de una entrada a pantalla completa, con fondo blanco, el código debajo y la pantalla encendida (wake lock) |
| `/carrito` | **Carrito** en tres pasos (`?paso=carrito\|asistentes\|pago&pedido=`): las líneas (plazas con − y +, aviso si la salida cambió, el total), un **titular por plaza** ("Soy yo" en la primera de cada salida) y el **pago** con Stripe y la cuenta atrás. Solo con sesión. La cabecera enseña cuántas plazas lleva |
| `/reserva/:orderId` | Los enlaces de antes: lleva a `/mi-cuenta/compras/:orderId` con su query |
| `/guia/salidas` | **Mis salidas** del anfitrión (o del admin): vendidas, dentro y sin pagar. Solo el guía (`guideGuard`); en la cabecera, "Mis salidas" |
| `/guia/salidas/:departureId` | **Check-in**: el contador, escanear el QR con la cámara o teclear el código, la tarjeta verde, ámbar o roja (y vibra), la lista de asistentes con búsqueda, deshacer en 10 minutos y refresco cada 15 s |
| `**` | Página no encontrada, con enlace a las experiencias |

<table>
  <tr>
    <td width="50%"><img src="../docs/screenshots/web-shop.jpg" alt="Shop filtrado por Costa, con el pórtico de filtros y las tarjetas con su hito kilométrico"></td>
    <td width="50%"><img src="../docs/screenshots/web-detalle.jpg" alt="Detalle de una experiencia con la galería en mosaico, el cartel de la ruta y las salidas como billetes"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>Shop</b>: los filtros, la búsqueda y la página van en la URL</sub></td>
    <td align="center"><sub><b>Detalle</b>: la salida elegida, en la URL; la completa se ve, pero no se elige</sub></td>
  </tr>
</table>

### Cómo viajan los datos

```mermaid
flowchart LR
    U["URL<br/>?categoria=&pagina="] -->|"queryParamMap"| ST["Store<br/>signals"]
    P["Página<br/>(componente)"] -->|"filtrar, buscar,<br/>ordenar"| R["Router"]
    R -->|"escribe"| U
    ST -->|"un AbortController<br/>por petición"| SV["ApiService<br/>promesas"]
    SV --> I["timeoutInterceptor"] --> B["/api/shop"]
    ST -.->|"signals"| P
    classDef node fill:#0c2419,stroke:#c6f04d,color:#e8f3ec,stroke-width:2px
    classDef api fill:#1b7a4e,stroke:#0c2419,color:#ffffff
    class U,ST,P,R,SV,I node
    class B api
```

La página nunca llama a la API ni cambia el estado directamente:

- **Lee** del store, que expone el resultado como signals.
- **Para filtrar, buscar u ordenar**, el store escribe la URL con el router.
- **Al cambiar la URL**, la página se lo pasa al store (`sync`), que pide la página nueva.

Así, recargar, compartir el enlace o ir atrás enseñan exactamente lo mismo.

- **`ApiService`** es la única puerta hacia la API, la IA y las opiniones: `get(url, params, { signal })` devuelve una promesa y acepta un `AbortSignal`; `post`, `patch` y `delete` para escribir, y `stream` para el chat. Los parámetros vacíos no viajan.
- **`timeoutInterceptor`** corta la petición a los `apiTimeout` milisegundos.
- **Cada store** (`HomeStore`, `ShopStore`, `ExperienceStore`, `GuideStore`, `ReviewsStore`, `AiInsightsStore`, `ChatStore`, `CartStore`) guarda su estado con signals: lo que ha llegado, si está cargando, el error y lo que se ha elegido.

### La URL es la fuente de verdad

Los parámetros del Shop van en español y `shop-query.ts` los traduce a los de `/api/shop`. Lo que no vale en la URL (una página que no es un número, una dificultad que no existe, un slug mal escrito) se ignora, como si no estuviera.

| URL | API | Qué es |
|---|---|---|
| `categoria`, `anfitrion`, `ubicacion` | `category`, `host`, `location` | Por slug, igual que los enlaces del Home |
| `buscar` | `search` | Palabras enteras del título y la descripción |
| `dificultad` | `difficulty` | `facil`, `media` o `dificil` |
| `con-fechas=si` | `hasDepartures=true` | Solo las que tienen salidas reservables |
| `precioMin`, `precioMax` | `priceMin`, `priceMax` | El slider de precio, en euros (de 0 a 400, de 10 en 10). En los extremos no se envían: sin límite por ese lado |
| `orden` | `sort` | `proximas`, `precio`, `precio-desc` o `titulo`. Sin orden, novedades (o las que mejor encajan, si se busca) |
| `pagina` | `page` | 12 por página. La primera no lleva parámetro |
| `salida` (en el detalle) | – | La salida elegida, por su slug |

- **Cambiar un filtro** vuelve a la primera página. "Quitar los filtros" los quita todos, la búsqueda también, y deja el orden.
- **Una página que ya no existe** (se ha quitado un filtro, o el enlace es viejo) pasa a la última con `replaceUrl`, sin dejar un paso atrás inútil.
- **Un slug que no existe** deja el Shop vacío y sale como filtro "no encontrado", que se puede quitar.
- **Elegir una salida** escribe `?salida=` con `replaceUrl`: tocar varias no llena el historial.
- **Al volver del detalle** con "Volver a las experiencias", el Shop queda como estaba, con sus filtros y su scroll.

### Peticiones sin carreras

El enunciado pide evitar que una respuesta vieja pise a una nueva, con **`AbortController`** y **`debounce`**. Los dos están a la vista en el código, no escondidos en una librería:

- **Un `AbortController` por petición.** Cada store guarda el de su última petición; al pedir otra, hace `abort()` de la anterior. Al salir de la página, aborta lo pendiente.
- **La señal llega a la petición.** HttpClient no admite un `AbortSignal`, así que `ApiService` cancela la suscripción al abortar; con `withFetch()` eso aborta el `fetch` de verdad (en el navegador sale como `net::ERR_ABORTED`). Se pasa por HttpClient, y no por `fetch` directamente, para que siga valiendo el interceptor del tiempo de espera.
- **Lo abortado no es un error.** La promesa se rechaza con un `AbortError` (`isAbortError()`), que el store descarta: ni aviso ni estado de error.
- **Una sola espera, de 300 ms**, en el componente de búsqueda (`SEARCH_DEBOUNCE_MS`). El store no espera: cinco teclas seguidas hacen una sola petición. Enter busca al momento.
- **Sin parpadeos.** Mientras llega la página nueva, la anterior se sigue viendo, atenuada. La primera vez, esqueletos con la forma de las tarjetas.

### Errores

`core/api/api-error.ts` convierte cualquier fallo en un `ApiError` con un mensaje para el público:

| Tipo | Cuándo | Mensaje |
|---|---|---|
| `network` | Sin respuesta (API parada, sin red) | "No hemos podido conectar. Comprueba tu conexión y vuelve a intentarlo." |
| `timeout` | Pasan los `apiTimeout` ms | "Está tardando demasiado en responder. Vuelve a intentarlo." |
| `notFound` | 404 | "No hemos encontrado lo que buscabas. Puede que ya no esté disponible." |
| `invalid` | 400 | "Esa búsqueda no se puede hacer. Quita los filtros y vuelve a intentarlo." |
| `server` | 5xx y el resto | "Algo ha fallado de nuestro lado. Vuelve a intentarlo en unos minutos." |

Cada pantalla tiene sus estados:
- **Cargando:** esqueletos, con `aria-busy`.
- **Vacío:** con salida. En el Shop, "Quitar los filtros", y si se buscaba, la pista de las palabras enteras.
- **Error:** el motivo y "Reintentar".
- **No encontrado:** el detalle de una experiencia que no existe o no se ve.

### El carrito

Con la sesión abierta, el cliente guarda en el carrito las salidas que quiere reservar. El carrito vive en la API (`/api/cart`, ver [su README](../moto-routes-api/README.md#el-carrito)): la web no calcula nada. Cada cambio devuelve el carrito entero ya recalculado (precios, plazas libres y totales) y la web solo lo sustituye.

<table>
  <tr>
    <td width="66%"><img src="../docs/screenshots/web-carrito.jpg" alt="La página Tu carrito: dos salidas con su foto, fecha, anfitrión, plazas con menos y más, subtotal y Quitar, y a la derecha el resumen con el total y Finalizar reserva desactivado"></td>
    <td width="34%"><img src="../docs/screenshots/web-carrito-anadir.jpg" alt="La taquilla del detalle: la salida elegida, el selector de plazas con su precio y el botón Añadir al carrito, con el aviso Añadido a tu carrito"></td>
  </tr>
  <tr>
    <td align="center"><sub><b>/carrito</b>: el contador de la cabecera, las líneas y el resumen</sub></td>
    <td align="center"><sub><b>Detalle</b>: cuántas plazas y "Añadir al carrito"</sub></td>
  </tr>
</table>

**La regla UI/UX.** El carrito separa lo que se ve de lo que pasa:

| Capa | Pieza | Qué hace |
|---|---|---|
| **UX** | `core/cart/cart.service.ts` | **CartService**: las cinco llamadas a `/api/cart` por `ApiService` (así viajan las cookies y el token se renueva solo), sin estado. Desenvuelve el `{ data }` y deja los errores tal cual |
| **UX** | `core/cart/cart.store.ts` | **CartStore** (uno para toda la web, `providedIn: 'root'`): el carrito en signals privados que se leen como `readonly` (`cart`, `status`, `error`, `adding`, `clearing`, `pendingItemId`) y sus `computed` (`items`, `totalItems`, `total`, `isEmpty`, `hasWarnings`, `canCheckout`). `load`, `add`, `setQuantity`, `remove` y `clear` devuelven `true` o `false` y dejan el motivo en `error()`, ya en español |
| **UI** | `features/cart/cart-page/` | **pageCart**: la página `/carrito`. Es la única pieza que habla con el store: le pasa los datos a los componentes y sus avisos al store. Al entrar vuelve a pedir el carrito, así el precio y las plazas son los de ahora |
| **UI** | `features/cart/components/cart-layout/` | **layout**: el resumen pegado al lado (plazas, total, "Finalizar reserva" y vaciar) y, dentro, las líneas que le pasa la página (`<ng-content>`). Solo `input` y los `output` `checkout` y `clear` |
| **UI** | `features/cart/components/cart-item-details/` | **details**: una línea. La foto, la fecha, el anfitrión, el precio por persona, las plazas con − y + (hasta las libres y el tope de 10), el subtotal, quitar y el aviso de su estado. Solo `input` (`item`, `pending`) y `output` (`quantityChange`, `remove`) |

Los componentes de UI no inyectan nada: reciben datos y emiten eventos, como los de `shared`. El flujo es el de siempre, **componente → store → service → `ApiService` → `/api/cart`**:

```mermaid
sequenceDiagram
    participant D as cart-item-details
    participant P as cart-page
    participant S as CartStore
    participant C as CartService
    participant A as /api/cart
    D->>P: quantityChange(3)
    P->>S: setQuantity(línea, 3)
    Note over S: pendingItemId = línea (sus botones, desactivados)
    S->>C: setQuantity(línea, 3)
    C->>A: PATCH /api/cart/items/:itemId { quantity: 3 }
    A-->>C: { data: el carrito recalculado }
    C-->>S: el carrito
    Note over S: cart.set(carrito): los computed, la cabecera y la página se actualizan solos
```

Detalles:

- **Sigue a la sesión.** Un `effect` mira `auth.user()?.id`: al entrar un cliente carga su carrito y al salir lo olvida sin pedir nada. Si el cliente no cambia, no hace nada (así no aborta la carga que ha pedido la página).
- **Una carga no pisa a otra.** `load` lleva su `AbortController`, como el resto de stores; un cambio que llega después aborta la carga en curso, que es más vieja.
- **Añadir desde el detalle.** Con la salida elegida, un selector de plazas (hasta las libres o 10) y "Añadir al carrito". Sin sesión lleva a `/entrar?volver=` con la salida en la URL, y al entrar se vuelve a ella. Al añadir: "Añadido a tu carrito. Ver carrito".
- **La cabecera** enseña el carrito con cuántas plazas lleva (`totalItems`), solo con sesión.
- **Cada línea avisa de lo suyo**, con lo que dice la API: precio cambiado (antes y ahora), pocas plazas libres o salida que ya no se puede reservar (atenuada y sin enlace). Las que no se pueden comprar no cuentan en el total, y con alguna así `canCheckout` es `false`.
- **Añadir no suma dos veces.** Cada vez que el cliente pulsa "Añadir al carrito", `CartStore.add` crea una clave con `crypto.randomUUID()` y `CartService.add(input, key)` la manda en la cabecera `Idempotency-Key` (`ApiService.post` admite `{ headers }`). Es **una clave por intención, no por petición**: si falla sin saber si llegó a la API (sin conexión, tiempo de espera, un 5xx o `IDEMPOTENCY_IN_PROGRESS`), el store guarda la clave con esa salida y esas plazas (`pendingAdd`), y si el cliente vuelve a pulsar lo mismo, la reutiliza. Si la primera sí llegó, la API devuelve la respuesta guardada y no suma otra vez. Tras un éxito, un 4xx de negocio (`NOT_ENOUGH_SEATS`...), con otra salida u otras plazas, o al cerrar sesión, la siguiente clave es nueva. El `authInterceptor`, al repetir tras renovar el token, manda las mismas cabeceras, así que también lleva la misma clave. Ver [la idempotencia en la API](../moto-routes-api/README.md#peticiones-a-la-vez-e-idempotencia).
- **Los errores, en español** (`cartErrorMessage`), por su `code`: "Solo quedan 2 plazas en esa salida.", "Esa salida ya no se puede reservar.", "Tu carrito ya tiene el máximo de salidas distintas…", "Todavía estamos añadiendo esa salida. Espera un momento.". `errorCode()`, que lee ese `code`, está en `core/api/api-error.ts` y la comparten el carrito y las opiniones.

### Comprar: asistentes, pago y entradas

Del carrito a unas **entradas a nombre de cada asistente**, pagadas con **Stripe**. Lo importante pasa en el [servicio de pagos](../moto-routes-payment/README.md#la-compra) (`/payments`): crea el pedido, aparta las plazas en la API 15 minutos, pone el importe, decide si el pago está hecho y firma los QR. La web pinta los pasos, el formulario de Stripe y las entradas. La tarjeta va directa de la web a Stripe: nunca pasa por Routly.

<table>
  <tr>
    <td width="50%"><img src="../docs/screenshots/web-carrito-pasos.jpg" alt="El carrito en el paso de asistentes: un formulario por plaza, agrupado por salida, con Soy yo en la primera"></td>
    <td width="50%"><img src="../docs/screenshots/web-mis-entradas.jpg" alt="Mis entradas: próximas con el titular enmascarado, ver el QR y cambiar el titular"></td>
  </tr>
  <tr>
    <td width="50%"><img src="../docs/screenshots/web-mis-compras.jpg" alt="Mis compras en Mi cuenta: cada pedido con su estado, total y fecha"></td>
    <td width="50%"><img src="../docs/screenshots/web-guia-check-in.jpg" alt="El check-in del guía: el contador, escanear QR o teclear el código y la lista de asistentes"></td>
  </tr>
</table>

**El recorrido.** `/carrito` → "Continuar" → **asistentes** (`AttendeesStore`: un formulario por plaza; "Soy yo" rellena la primera de cada salida con el perfil y el documento enmascarado, y si el perfil no deja comprar, avisa con `?volver=`) → "Ir al pago" → `CartStore.checkout()` crea el pedido con los titulares (`POST /payments/checkout` con una `Idempotency-Key` por intención, guardada en `sessionStorage`) → **pago** (`CheckoutStore`: el Payment Element y la cuenta atrás) → `/mi-cuenta/compras/:orderId`. Con el pedido creado los pasos de antes se cierran: solo queda "Cancelar pedido".

**La regla UI/UX**, la misma que en el carrito: la página habla con los stores y los componentes solo pintan.

| Capa | Pieza | Qué hace |
|---|---|---|
| **UX** | `core/checkout/order.service.ts`, `payment.service.ts` | Las llamadas a `/payments/checkout`, `/payments/orders` (crear, leer, mis compras y cancelar) y al intent y el confirm, sin estado. Los importes van en céntimos |
| **UX** | `core/checkout/stripe.service.ts` | Envuelve `@stripe/stripe-js` (de `/pure`: el script se descarga al llegar al pago) con la clave **publicable** |
| **UX** | `core/checkout/checkout.store.ts` | Las fases del pago (`loading`, `ready`, `paying`, `processing`, `paid`, `failed`, `expired`, `cancelled`, `refunded` y `error`), la cuenta atrás, `resume` (la vuelta de 3D Secure) y `checkAgain` |
| **UX** | `core/cart/attendees.store.ts` | Los titulares de cada plaza, validados como en el servidor (`core/identity`: DNI y NIE con su letra) |
| **UX** | `core/checkout/my-orders.store.ts`, `core/tickets/` | Mis compras; mis entradas (próximas y pasadas), su QR (la librería `qrcode` se carga al abrirlo) y cambiar el titular (solo quien compró y hasta 24 h antes) |
| **UX** | `core/guide/` | El guía: sus salidas y el check-in (`CheckInStore`: el mismo QR en menos de 3 s no cuenta, la tarjeta y su tono, deshacer y el refresco) |
| **UI** | `features/cart/` | La página de tres pasos y sus piezas: `checkout-steps`, `attendees-form`, `checkout-payment` (con `payment-form` y `order-summary`) |
| **UI** | `features/account/` | Mis compras y su detalle, mis entradas, el QR a pantalla completa y el diálogo de cambiar el titular |
| **UI** | `features/guide/` | Mis salidas, el check-in y el lector de QR (`BarcodeDetector` del navegador) |

Detalles:

- **Recargar no crea otro cobro**: el servicio de pagos devuelve siempre el mismo PaymentIntent del pedido, y la `Idempotency-Key` del checkout, el mismo pedido.
- **3D Secure**: Stripe vuelve a `/mi-cuenta/compras/:orderId?payment_intent=…`; se confirma solo y se limpia la URL. Los enlaces viejos a `/reserva/:orderId` llevan allí.
- **Los guards esperan a la sesión guardada** (`authGuard`, `buyerGuard` y `guideGuard`): al recargar una página de Mi cuenta o del guía aún no se sabe quién es, y los tres preguntan a auth antes de decidir.
- **Los errores, en español**, por su `code` (`core/checkout/checkout-errors.ts`, `core/tickets/ticket-errors.ts`).
- **Los specs nunca cargan Stripe**: `core/checkout/testing/checkout.fixtures.ts` tiene un Stripe falso, y los stores reciben por tokens la hora y las esperas.

**Probarlo.** Con `STRIPE_SECRET_KEY` en el servicio de pagos, paga con `4242 4242 4242 4242` (sale bien), `4000 0025 0000 3155` (pide 3D Secure) o `4000 0000 0000 9995` (rechazada), cualquier fecha futura y un CVC de 3 cifras.

**Mi cuenta y el guía**, en capturas:

<table>
  <tr>
    <td width="33%"><img src="../docs/screenshots/web-cuenta-resumen.jpg" alt="El resumen de Mi cuenta: el perfil completado, lo que falta y la próxima salida"></td>
    <td width="33%"><img src="../docs/screenshots/web-cuenta-datos.jpg" alt="Datos personales: nombre legal, nacionalidad, carné y contacto de emergencia"></td>
    <td width="33%"><img src="../docs/screenshots/web-cuenta-documento.jpg" alt="El documento enmascarado, con cambiarlo y el consentimiento"></td>
  </tr>
  <tr>
    <td width="33%"><img src="../docs/screenshots/web-guia-salidas.jpg" alt="Mis salidas del guía: vendidas, dentro y sin pagar"></td>
    <td width="33%" align="center"><img src="../docs/screenshots/web-guia-check-in-movil.jpg" alt="El check-in en el móvil: el contador, escanear QR o teclear el código" width="220"></td>
    <td width="33%"></td>
  </tr>
</table>

### La sesión del cliente

La web usa el mismo servicio de auth que el panel: **token de acceso** (JWT de 15 min) y **refresh** (7 días, de un solo uso), los dos en **cookies `httpOnly`** que pone auth. El JavaScript de la página no ve ningún token.

```mermaid
sequenceDiagram
    participant W as Web
    participant A as Auth (/auth)
    W->>A: POST /auth/login (o /register)
    A-->>W: cookies routly_session + routly_refresh, y el usuario
    W->>A: GET /auth/me (o cualquier /api)
    A-->>W: 401 (el token ha caducado)
    W->>A: POST /auth/refresh (con la cookie de refresh)
    A-->>W: cookies nuevas (el refresh anterior queda "used")
    W->>A: repite GET /auth/me
    A-->>W: 200
```

| Pieza | Qué hace |
|---|---|
| `core/auth/auth.store.ts` | **AuthStore** con signals: `user`, `hasSession`, `isLoggedIn`, `firstName`. Guarda en `localStorage` solo de quién es la sesión y hasta cuándo se renueva, nunca un token. Por el evento `storage`, entrar o salir en una pestaña se ve en todas |
| `core/auth/auth.service.ts` | **AuthService**: `login`, `register`, `restore` (`GET /auth/me` al arrancar), `refresh` (uno compartido aunque fallen varias peticiones a la vez), `logout` y `logoutAll`. Si la sesión termina estando en `/mi-cuenta` o `/carrito`, lleva al login |
| `core/auth/auth.interceptor.ts` | **authInterceptor**: manda `withCredentials: true` a `/api`, `/auth` y `/ai` (y a nadie más). Con un 401 y sesión, llama a `/auth/refresh` y repite la petición una vez; si el refresh falla (o el token es `TOKEN_INVALID`), cierra la sesión |
| `core/auth/auth.guards.ts` | **authGuard** (`/mi-cuenta` y `/carrito`) y **guestGuard** (`/entrar`, `/registro`). Esperan a que se confirme la sesión guardada antes de decidir. `safeReturnUrl` solo deja volver a rutas propias |

La cookie de acceso dura lo mismo que el token: cuando caduca, el navegador la tira y la petición llega sin ella. Por eso el interceptor renueva con **cualquier** 401 si hay sesión, no solo con `TOKEN_EXPIRED`.

En desarrollo, `proxy.conf.json` manda `/auth` a `http://localhost:3002`, así que todo va por el mismo origen y las cookies `SameSite=Strict` funcionan.

### Rendimiento

- **Carga diferida por rutas.** Cada pantalla es un trozo que se pide al entrar en ella (el Home, unos 11 kB; el Shop, unos 11 kB; el detalle, unos 18 kB). Al entrar se descargan unos 112 kB.
- **Solo se pide lo que se ve.** Una página de 12 experiencias en el Shop. El Home pide las experiencias una vez (`limit=50`) y de ellas saca el total, las cifras y las destacadas; las opiniones llegan después, sin hacer esperar a la página, y si fallan se queda sin ellas.
- **Imágenes con su caja reservada** (`aspect-ratio`, `width` y `height`) y carga diferida; la primera de la página (la portada del Home, la primera foto de la galería), con `fetchpriority="high"`. `ui-photo` monta el `srcset` con las CDN que dan la foto a otro ancho (Unsplash y Wikimedia).
- **Peticiones sin repetir ni pisarse:** ver [Peticiones sin carreras](#peticiones-sin-carreras).

## Patrones de Angular

| Patrón | Dónde | Por qué |
|---|---|---|
| Sin zone.js (`provideZonelessChangeDetection`) | `app.config.ts` | La vista se actualiza cuando cambia un signal, no tras cada evento |
| Componentes standalone y `OnPush` | Todos | Sin `NgModule`; cada componente declara lo que importa |
| `signal`, `computed`, `effect` | Stores y páginas | Estado reactivo sin suscripciones manuales |
| `input()`, `model()`, `output()` | Componentes de `shared/ui` | API de componentes basada en signals |
| `inject()` | Todos | Sin inyección por constructor |
| Store provisto en la página (`providers: [ShopStore]`) | `features/*` | El estado vive con la pantalla y se limpia (y cancela) al salir |
| `withComponentInputBinding` | Router | El `:slug` de la URL llega al detalle como `input()` |
| `queryParamMap` + `takeUntilDestroyed` | Shop y detalle | La URL entra en el store cada vez que cambia |
| `withInMemoryScrolling` | Router | Arriba al cambiar de página; al volver atrás, a donde estaba |
| `TitleStrategy` propia | `core/services/page-meta.strategy.ts` | Título y descripción de cada página; el detalle pone el suyo con el nombre de la experiencia |
| Composición lista + tarjeta | `place-rail` + `place-card`, `experience-list` + `experience-card` | La lista no sabe pintar una tarjeta; la tarjeta no sabe de dónde vienen los datos |
| Control flow `@if`, `@for`, `@switch` | Plantillas | Sintaxis nativa, sin directivas estructurales |
| Referencias de plantilla tipadas (`#sort`) | Selects y casillas del Shop | El valor llega con su tipo, sin `$any` |

## Componentes reutilizables

Los cuatro que pide el enunciado (carrusel, filtros, búsqueda y paginación), más los que los acompañan. Están en `shared/ui/`, no saben nada de experiencias y cada uno tiene su spec.

<details>
<summary><b><code>ui-carousel</code></b>: carrusel con scroll-snap, arrastre y teclado</summary>

```html
<ui-carousel label="Tipos de carretera">
  @for (category of categories(); track category._id) {
    <a class="card" [routerLink]="['/experiencias']" [queryParams]="{ categoria: category.slug }">…</a>
  }
</ui-carousel>
```

- Cada hijo proyectado es una tarjeta; su ancho lo pone quien lo usa.
- Con el dedo, el scroll nativo con `scroll-snap`: tiene inercia y se puede parar a mitad.
- Con el ratón, arrastre 1:1 que, al soltar, sigue con su inercia hasta la tarjeta más cercana. Un arrastre no cuenta como clic.
- Botones "Anteriores" y "Siguientes" (casi una pantalla), desactivados en los extremos. Si no hay nada que desplazar, no salen.
- Con el teclado, ← y → pasan el foco a la tarjeta de al lado.
- Es una región `aria-roledescription="carrusel"` con su nombre, y las tarjetas, una lista.
- Con movimiento reducido, los saltos son instantáneos.
- Variables CSS: `--carousel-gap` (espacio entre tarjetas) y `--carousel-inset` (margen interior).

</details>

<details>
<summary><b><code>ui-search-box</code></b>: búsqueda con espera y botón de borrar</summary>

```html
<ui-search-box label="Buscar experiencias" placeholder="costa, pirineo…"
  hint="Busca palabras enteras" [value]="store.query().search" (search)="store.setSearch($event)" />
```

- Espera 300 ms (`SEARCH_DEBOUNCE_MS`) desde la última tecla y emite el texto sin espacios de más, solo si ha cambiado. Enter busca al momento.
- El botón de borrar sale cuando hay texto: vacía, emite y devuelve el foco al campo.
- El valor que llega de fuera (la URL) se enseña y no se vuelve a emitir.
- Etiqueta para el lector de pantalla y pista unida con `aria-describedby`. El campo usa 16 px: en el móvil no hace zoom al enfocarlo.

</details>

<details>
<summary><b><code>ui-filter-group</code></b>: un filtro de una opción</summary>

```html
<ui-filter-group legend="Tipo de carretera" allLabel="Cualquiera"
  [options]="[{ value: 'montana-1a2b', label: 'Montaña', count: 6 }]" [(value)]="categoria" />
```

- Radios dentro de un `fieldset` con su leyenda: con el teclado, las flechas cambian de opción.
- La opción de "todas" va primero; cada opción, con cuántos resultados tiene ("Montaña, 6" para el lector de pantalla).
- `value` es el elegido, o `null`.

</details>

<details>
<summary><b><code>ui-active-filters</code></b>: los filtros puestos</summary>

```html
<ui-active-filters [filters]="[{ key: 'categoria', label: 'Montaña' }]" (remove)="quitar($event)" (clear)="quitarTodos()" />
```

Cada filtro con su botón de quitar ("Quitar el filtro Montaña") y "Quitar los filtros". Sin filtros no enseña nada.

</details>

<details>
<summary><b><code>ui-pager</code></b>: paginación por enlaces</summary>

```html
<ui-pager [page]="page()" [totalPages]="totalPages()" />
```

- Cada página es un enlace (`?pagina=3`) que conserva el resto de parámetros; la primera no lleva parámetro.
- Con muchas páginas: la primera, la última y las vecinas de la actual, con un hueco donde se salta ("1 … 9 10 11 … 20", `pageItems`).
- La actual no es un enlace y se anuncia con `aria-current`. Con una sola página, no se enseña.

</details>

<details>
<summary><b><code>ui-price-range</code></b>: slider de precio con dos tiradores</summary>

```html
<ui-price-range [floor]="0" [ceiling]="400" [step]="10" [value]="{ min: 40, max: null }"
                (valueChange)="setPrice($event.min, $event.max)" />
```

- Dos `input type="range"` nativos superpuestos: funcionan con el teclado y los lectores de pantalla ("Precio mínimo", "Precio máximo").
- El texto de encima cambia mientras se arrastra ("Hasta 150 €", "40 € – 200 €"), pero solo avisa al soltar: no se pide una página por cada paso.
- Los tiradores no se cruzan, y un extremo es "sin límite" (`null`).

</details>

<details>
<summary><b><code>ui-photo</code></b>: foto con el paisaje de la marca debajo</summary>

```html
<ui-photo [src]="experience.coverImage?.url ?? null" [seed]="experience.slug" [scene]="sceneFor(category.name)" alt="" [priority]="true" />
```

- La foto llena su caja; la proporción la pone quien la usa con `aspect-ratio`.
- Debajo siempre está un **paisaje de la marca** (`landscape.ts`): una escena por tipo de carretera (`scene`: montaña con nieve, costa con su cabo y el mar, puertos en zigzag, viñedos con hileras de cepas, o una general) y una de cuatro luces (alba, mediodía, atardecer o noche con estrellas). Todo sale del `seed`: siempre el mismo dibujo para el mismo, y distinto entre tarjetas. La carretera oscura con su línea lima no cambia. `sceneFor()` saca la escena del nombre de la categoría. La foto aparece encima cuando llega.
- Sin url, si la foto falla o si el servidor no contesta nunca, se queda el paisaje: nunca hay un hueco ni un icono roto.
- Con `priority`, la imagen se pide enseguida (la primera de la página).

</details>

Además: `ui-difficulty` (la dificultad en tres tramos y con su nombre, nunca solo con color) y, copiados del panel, `ui-icon`, `ui-brand-mark` y `ui-skeleton`.

## Iconos

<details>
<summary><b>Ver cómo añadir un icono</b></summary>

Los iconos son de [Phosphor](https://phosphoricons.com). Para no empaquetar la librería entera, solo se incluyen los que aparecen en `tools/generate-icons.mjs` (hoy, 23).

Para usar uno nuevo, añade su nombre a esa lista y ejecuta:

```bash
npm run icons
```

Después ya se puede usar con `<ui-icon name="nombre" />`. El nombre está tipado: uno que no esté en la lista no compila.

</details>

## Sistema de diseño

La misma marca que el panel, llevada a otra escena. El panel se lee como la instrumentación de una moto; la web, como la **señalización de la carretera**. La dirección ("Señales de carretera") se eligió entre tres bocetos (`design/bocetos-web/`). Sus piezas y reglas están en la sección "Superficie pública" de [`DESIGN.md`](../moto-routes-dashboard/DESIGN.md).

| Archivo | Contenido |
|---|---|
| `styles/tokens.css` | Los tokens del panel (colores, tipografía, espacios, radios, sombras, duraciones) y, al final, los de la web: el verde de las señales, las placas, el margen lateral y el ancho del contenido |
| `styles/base.css` | Estilos de partida, foco visible y movimiento reducido |
| `styles/primitives.css` | El contenedor, la banda y los botones |
| `styles/forms.css` | Los campos de formulario (`.field`) y el aviso de error: los usan las páginas de cuenta, el formulario de opiniones y el buscador |

El resto de estilos va con su componente, en su `.css`.

![accent](https://img.shields.io/badge/accent-%23c6f04d-c6f04d?style=for-the-badge&labelColor=c6f04d) ![sign](https://img.shields.io/badge/sign-%2314663f-14663f?style=for-the-badge&labelColor=14663f) ![band](https://img.shields.io/badge/band-%230c2419-0c2419?style=for-the-badge&labelColor=0c2419) ![plate](https://img.shields.io/badge/plate-%23ffffff-ffffff?style=for-the-badge&labelColor=ffffff) ![ink](https://img.shields.io/badge/ink-%230f1a15-0f1a15?style=for-the-badge&labelColor=0f1a15)

**Las piezas de la señalización:**

| Pieza | Dónde | Qué es |
|---|---|---|
| Panel de orientación | Home, detalle | Verde, con un filete blanco interior de 3 px. Es navegación: cada fila (nombre, cuántas y flecha) es un enlace. En el detalle, el cartel de la ruta |
| Placa de población | Carril de destinos, cartel de la ruta | Blanca con borde de tinta: el origen y el destino |
| Placa lima | Carril de guías | Los anfitriones, con texto oscuro |
| Hito kilométrico | Home, tarjetas del Shop | Blanco con capuchón lima: el total de experiencias y los km de cada ruta |
| Pórtico | Shop | Los filtros como placas en fila, con el valor elegido en grande |
| Billete de salida | Detalle | Contorno discontinuo; la elegida, sólido y con el sello lima; la completa, atenuada |

**La regla de la señal.** Una placa siempre se puede leer y pulsar como lo que es (enlace, filtro, opción): la señal es la interfaz, nunca un adorno.

**Tema claro y oscuro.** El mismo script que el panel pone el tema antes de pintar, con la misma clave (`routly.theme`): quien eligió oscuro en una cara lo tiene en la otra. Las señales son verdes en los dos temas. Todas las combinaciones de texto y fondo cumplen contraste **WCAG AA** en los dos (la más justa, 5,66:1).

**Movimiento.** Poco y con intención:
- la flecha de una fila del panel se rellena de lima al pasar o enfocar, como la salida que vas a tomar;
- la foto de las tarjetas crece un 3 % al pasar por encima;
- la hoja de filtros del móvil sube al abrirse;
- al abrir una experiencia, la foto de su tarjeta crece hasta su sitio en el detalle (View Transitions: `core/motion/photo-flight.ts` y la directiva `appPhotoFlight`). Mientras llegan los datos se ve esa misma foto, que ya estaba descargada. Si el navegador no tiene View Transitions, se cambia de página sin más;
- las listas del Home y las parecidas entran en cascada la primera vez que se llega a ellas (`appReveal`). Lo que ya se ve al cargar no se toca.

Con `prefers-reduced-motion`, nada se desplaza y no hay transiciones.

**Rendimiento y accesibilidad.** Con la web compilada, Lighthouse en escritorio da 93 y 100 en el Home, 97 y 100 en el detalle y 99 y 100 en el Shop (rendimiento y accesibilidad). El pie queda siempre fuera de la primera pantalla, así que no salta mientras llega la página. axe no encuentra nada en ninguna página, en los dos temas, a 1280 y a 390 px.

**Responsive.** Mínimo 320 px sin scroll horizontal. Por debajo de 860 px, el pórtico pasa a ser la búsqueda más un botón "Filtros" que abre la hoja inferior. Los objetivos táctiles miden 44 px.

**Probado con el peor caso.** `design/peor-caso/worst-case.js` es un script de desarrollo que se inyecta en el navegador y deforma las respuestas de `/api/shop` con valores reales al límite de la API. No hay código de demo en la app y se quita recargando. Con él se probaron las tres pantallas a 320 y 1280 px:
- títulos de 120 caracteres y un pueblo galés de 58 letras;
- 1284 experiencias y precios de 100.000 €;
- una sola plaza y salidas completas;
- sin fotos, sin anfitrión y sin salidas, más los modos "vacío" y "uno".

Nada desborda, las tarjetas de una fila quedan alineadas y no aparece ningún `undefined` ni `NaN`.

<details>
<summary><b>Ver la web en el móvil</b></summary>
<br>
<p align="center">
  <img src="../docs/screenshots/web-movil.jpg" alt="Shop en el móvil, con la búsqueda, el botón de filtros y una tarjeta" width="320">
</p>
</details>

## Tests

```bash
npx ng test --watch=false --browsers=ChromeHeadless
```

395 tests en 74 specs, casi todos escritos antes que el código (TDD). Los stores y las páginas se prueban con la URL de verdad (`RouterTestingHarness`) y la API simulada (`HttpTestingController`).

| Spec | Qué prueba |
|---|---|
| `api.service.spec.ts` | Los parámetros que viajan, el error tal cual, que abortar cancela la petición y rechaza con un `AbortError`, escribir y el streaming del chat |
| `shop-query.spec.ts` | La URL en español a los parámetros de la API (también el precio), cada orden, la relevancia al buscar y lo que se ignora |
| `shop.store.spec.ts` | La URL manda; al cambiarla antes de la respuesta, la anterior se aborta y solo se pinta la última; lo anterior sigue a la vista; errores y reintentar; la página fuera de rango; los filtros puestos y "no encontrado" |
| `shop-page.component.spec.ts` | Esqueletos, el recuento anunciado, las tarjetas, el vacío, el error y la paginación |
| `home.store.spec.ts`, `home-page.component.spec.ts` | Las cinco peticiones a la vez (con el tablón), la portada, el panel y los carriles hacia el Shop filtrado, el carril vacío, el hito y el error |
| `departures-board.component.spec.ts` | El tablón: una fila por salida con su fecha, recorrido y precio, sin las que no tienen fecha, y "Ver todas" al Shop por fecha |
| `experience.store.spec.ts`, `experience-page.component.spec.ts` | La salida elegida desde la URL (nunca una completa), elegir sin llenar el historial, el título de la pestaña, "Añadir al carrito" (sin sesión lleva a entrar con `?volver=`; con sesión, las plazas elegidas y el aviso), sin salidas y no encontrada |
| `cart.store.spec.ts` | El carrito sigue a la sesión (carga al entrar, se olvida al salir), los computed salen de lo que manda la API, una carga aborta la anterior, cada cambio con su petición y su línea pendiente, y los errores traducidos (`NOT_ENOUGH_SEATS` con las plazas libres, `CART_FULL`...) |
| `cart-page.component.spec.ts`, `cart-layout.component.spec.ts`, `cart-item-details.component.spec.ts` | La página: cargando, vacío, error y las líneas, y vaciar con confirmación. El resumen, "Finalizar reserva" (crea el pedido y lleva a pagarlo) y desactivado con su motivo. La línea: − y + con su tope, el aviso de cada estado y quitar |
| `checkout.services.spec.ts` | Las URLs de `/payments`, los bodies y las cabeceras (la `Idempotency-Key` y los titulares al crear, sin importe al pagar) |
| `checkout.store.spec.ts` | Con un Stripe falso: pedido → intent → listo, recargar (el mismo intent), pagar, el doble clic, `processing` hasta `paid`, tarjeta rechazada y reintentar, sin red al confirmar (`checkAgain`, sin volver a cobrar), la vuelta de 3D Secure, la cuenta atrás que llega a cero (y no corta un pago en marcha), pedidos ya pagados, caducados, cancelados o reembolsados, y cancelar |
| `cart.store.spec.ts` (checkout) | Crear el pedido con los titulares: el total y la clave por intención, el carrito vacío después, `CART_TOTAL_CHANGED` relee el carrito y la clave reutilizada solo tras un fallo de red |
| `attendees.store.spec.ts`, `identity.spec.ts` | Un titular por plaza agrupado por salida, "Soy yo", la validación de DNI, NIE y pasaporte |
| `cart-page.component.spec.ts` (pasos), `payment-form.component.spec.ts`, `order-summary.component.spec.ts` | Los tres pasos en la URL, los pasos cerrados con el pedido creado, el Payment Element montado con el `clientSecret` y el resumen con la cuenta atrás |
| `order-detail-page.component.spec.ts`, `my-tickets.store.spec.ts`, `tickets-page.component.spec.ts`, `ticket-qr-page.component.spec.ts` | Una compra (y reanudar el pago y la vuelta del banco), mis entradas próximas y pasadas, cambiar el titular solo cuando se puede y el QR a pantalla completa |
| `account-shell`, `account-page`, `profile-page`, `document-page`, `security-page` y `privacy-page` (`.component.spec.ts`) | Mi cuenta: el menú (sin compras ni documento para el admin), el resumen, los datos con los errores en su campo, el documento con su consentimiento, la contraseña y la privacidad |
| `auth.guards.spec.ts` | Los guards, que esperan a la sesión guardada: `authGuard`, `guestGuard`, `buyerGuard` (el admin vuelve a Mi cuenta) y `guideGuard` (anfitrión o admin) |
| `departures-page.component.spec.ts`, `check-in-page.component.spec.ts`, `check-in.store.spec.ts`, `qr-scanner.component.spec.ts` | El guía: sus salidas, el check-in con QR o código (verde, ámbar o rojo), el mismo QR en 3 s, deshacer, el refresco y el lector de QR |
| `page-meta.strategy.spec.ts` | Título y descripción por ruta; el detalle no se pisa al cambiar `?salida=` |
| Componentes de `shared/ui` (7) | Carrusel, búsqueda (con reloj falso para la espera), filtro, filtros puestos, paginación, foto y el slider de precio (avisa al soltar, extremos sin límite, sin cruzarse) |
| `landscape.spec.ts` | La escena de cada tipo de carretera, el mismo dibujo para la misma semilla, la variedad y la línea lima de la carretera |
| `shop-format.spec.ts` | Precios con 0 o 2 decimales, fechas, horas y plurales |
| `app.component.spec.ts`, cabecera y pie | La cabecera sobre la foto solo en el Home, saltar al contenido, el tema, los enlaces y el carrito con su contador (solo con sesión) |

Además, la web pasó el detector de [impeccable](https://impeccable.style) (sin hallazgos) y una revisión de código cuyos diez hallazgos están corregidos.

## Limitaciones conocidas

- **Las fotos del seed** son fotos reales de cada sitio y de cada moto (Unsplash y Wikimedia Commons), enlazadas a su CDN. `ui-photo` monta el `srcset` (400, 640, 1024, 1600 y 2400 px; en Wikimedia, los anchos de sus miniaturas: 500, 960, 1280 y 1920) con el `sizes` que le pase quien la usa, y puede enseñar el crédito ("Foto: Autor · Unsplash") con el input `credit`. Los créditos vienen de `core/photos/photo-credits.ts`, que genera `npm run photos:credits` en la raíz desde `moto-routes-api/src/data/photos.js` (`creditFor(url, PHOTO_CREDITS)` y `creditLabel`). Si una foto no carga, se sigue viendo el paisaje de la marca de su tipo de carretera.
- **La búsqueda va por palabras enteras** (el índice de texto de la API): "pir" no encuentra "Pirineos". La pista del campo y el estado vacío lo explican.
- **Las reservas pagadas no se cancelan desde la web**: solo un pedido sin pagar. Cancelar una pagada (con su reembolso) llegará más adelante.
- **Mi cuenta es corta:** los datos, las reservas y cerrar la sesión. Editar el perfil o cambiar la contraseña llegará más adelante.
- **Sin SSR:** las páginas se pintan en el navegador. El título y la descripción cambian con cada página, pero un buscador que no ejecute JavaScript solo ve los generales.
- **Algunas piezas están copiadas del panel** (tokens, icono, marca, esqueleto, tema y tiempo de espera), con una línea al principio que lo dice: si cambian allí, hay que cambiarlas aquí.

<p align="right"><a href="#top">Volver arriba</a></p>
