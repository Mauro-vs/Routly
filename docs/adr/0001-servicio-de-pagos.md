# ADR-0001: sacar los pagos a un servicio propio (moto-routes-payment)

**Estado:** Aceptado (10-dic-2026, opción B)
**Fecha:** 10-dic-2026
**Decide:** Mauro
**Relacionado:** `prompt-stripe-payment.md` (las 10 fases que siguen a este ADR)

## Contexto

Routly ya cobra con Stripe, pero todo vive dentro de `moto-routes-api`. Ahí están las colecciones `orders`, `order_items`, `payments`, `bookings` y `stripe_events`, el SDK de Stripe, el webhook y los endpoints `/api/orders`, `/api/payments` y `/api/bookings`, con unos 40 tests entre `order.test.js`, `payment.test.js` y `webhook.test.js`.

El proyecto ya ha separado otras dos piezas en servicios propios:

- **`moto-routes-ai`** (3001): no tiene base de datos y solo lee `/api/shop`.
- **`moto-routes-auth`** (3002): comparte la base de datos `moto_routes` y es dueño de sus colecciones. Lee `users` y `roles` con `autoIndex: false`.

Las dos van detrás de la gateway (4000), que reparte por prefijo y comprueba el token con el JWKS de auth.

Lo que nos obliga a decidir ahora:

1. **La API mezcla dos responsabilidades.** Una es el catálogo y el stock (salidas, plazas, carrito). La otra es el dinero (pedidos, cobros, reembolsos, webhook). Con lo que viene, la parte de dinero va a triplicarse: entradas nominales con QR, check-in, reembolsos parciales, panel de ventas, correos y reconciliación con Stripe.
2. **El riesgo es distinto.** Un fallo en el catálogo enseña mal una ficha, pero un fallo en pagos cobra dos veces o deja plazas apartadas para siempre. Conviene aislar ese código, sus claves (`STRIPE_*` y las del QR) y sus tests.
3. **Hoy el pedido y las plazas son una sola transacción de MongoDB.** `orderService.create` bloquea el carrito, aparta plazas (`hold`), crea el pedido y vacía el carrito en la misma transacción. Separar los servicios rompe esa atomicidad, y hay que sustituirla por algo igual de seguro.

### Requisitos que la decisión tiene que cumplir

- Nunca overbooking: `seatsBooked + seatsHeld ≤ capacity` siempre.
- Nunca dos cobros por pedido, ni dos confirmaciones, aunque `/confirm` y el webhook lleguen a la vez.
- Nunca plazas apartadas para siempre si un servicio cae a mitad de la compra.
- Que siga siendo explicable en clase: el mismo stack, las mismas capas y pocos archivos por flujo.
- Que se pueda ejecutar en el PC de Mauro con un solo MongoDB (`rs0`) y `npm run dev`.

## Decisión

**Crear `moto-routes-payment`** (puerto 3003, prefijo `/payments`, detrás de la gateway y con sesión validada por el JWKS de auth).

- **Base de datos:** usa la misma `moto_routes` del replica set `rs0`, con **dueño por colección**, igual que el auth.
- **Coherencia:** la que hay entre pedido y plazas se mantiene con una **saga orquestada por pagos**. La API expone una API interna (`/internal/reservations`) que es idempotente por `orderId`, y tiene su propia red de seguridad por si pagos no completa la saga.

Más en detalle:

- **Pagos es dueño de** `orders`, `order_items`, `payments`, `stripe_events`, `tickets` (sustituye a `bookings`) y `checkout_requests`.
- **La API es dueña de** `departures` (el stock), `carts`, `cart_items`, `profiles` y la nueva `seat_reservations`.
- **Solo lectura compartida:** pagos lee `users`, `roles` y `revoked_tokens` para comprobar la sesión igual que la API (usuario y rol activos, `tokenVersion`, `jti` no revocado). Lo hace con modelos `autoIndex: false`, como el auth.
- **La dependencia va en un solo sentido:** pagos llama a la API y la API nunca llama a pagos. La API deja de saber que Stripe existe.
- **La llamada interna** va a `API_INTERNAL_URL/internal/*` con `X-Internal-Token` (un secreto compartido comparado con `timingSafeEqual`). La gateway responde 404 a `/internal/**`.

## Opciones que se han considerado

### Opción A: dejarlo todo en la API (como ahora)

| Dimensión | Valoración |
|---|---|
| Complejidad | Baja: ya está hecho y tiene tests |
| Coherencia | La mejor: una transacción de MongoDB cubre carrito, plazas y pedido |
| Aislamiento | Ninguno. Las claves de Stripe y el QR quedan en el mismo proceso que el catálogo, y un error en pagos afecta a toda la API |
| Crecimiento | Malo. Entradas, check-in, ventas, correos y reconciliación hincharían la API (ya es el servicio más grande) |
| Encaje con el proyecto | Va en contra de lo que ya se ha hecho con la IA y el auth |

**A favor:** no hay que mover nada y la atomicidad sale gratis.
**En contra:** mezcla responsabilidades, no aísla los secretos ni el riesgo, y no se puede explicar como arquitectura de servicios.

### Opción B: servicio propio, misma base de datos y dueño por colección (la elegida)

| Dimensión | Valoración |
|---|---|
| Complejidad | Media: hay una saga con compensaciones y una API interna con su contrato |
| Coherencia | Eventual, pero acotada. Las plazas se apartan en una transacción de la API, idempotente por `orderId`. Si pagos no completa el pedido, la API suelta las plazas a los `expiresAt + 5 min` |
| Aislamiento | Bueno: proceso, claves, tests y despliegue propios |
| Coste de migración | Bajo. Las colecciones conservan su nombre, así que no hay que copiar datos: solo se convierten `bookings` en `tickets` y se crean las `seat_reservations` de los pedidos vivos |
| Encaje con el proyecto | El mismo patrón que `moto-routes-auth` |
| Operación local | Un solo MongoDB y un servicio más en `npm run dev` |

**A favor:** separa el dinero del catálogo sin montar infraestructura nueva y reutiliza lo que ya funciona (`hold/book/release/bookLate`, `withTransaction`, el Stripe falso y el webhook). Además se puede explicar en una pizarra.
**En contra:** la base de datos compartida no impide por sí sola que un servicio toque colecciones de otro; se impone por convención y con tests. La lectura de `users` y `revoked_tokens` acopla un poco pagos con el modelo de usuarios.

### Opción C: servicio propio con base de datos propia (`moto_routes_payments`)

| Dimensión | Valoración |
|---|---|
| Complejidad | Media-alta: la misma saga que B, más una migración real de datos entre bases |
| Coherencia | La misma que B |
| Aislamiento | El mejor: nadie puede leer las colecciones del otro ni por error |
| Coste de migración | Alto. Hay que copiar `orders`, `order_items`, `payments` y `stripe_events`, y los scripts de seed e integridad pasan a trabajar con dos bases |
| Sesión | Pagos no podría leer `users` ni `revoked_tokens`. Para comprobar la sesión haría falta una llamada más a la API o al auth en cada petición, o fiarse solo de la firma del token |
| Encaje con el proyecto | Distinto del auth: habría dos formas de hacer lo mismo |

**A favor:** el límite entre servicios es físico y no depende de la convención.
**En contra:** más migración, más scripts y una llamada extra (o menos seguridad) en cada petición, sin ganar nada en coherencia respecto a B.

## Análisis de los compromisos

- **Atomicidad frente a aislamiento.** Con A, una sola transacción garantiza la atomicidad. Con B y C se pierde, y se sustituye por tres cosas:
  1. La **reserva de plazas sigue siendo atómica dentro de la API**: bloqueo del carrito, recálculo, `hold` condicional y vaciado en una sola transacción. El overbooking sigue siendo imposible.
  2. **Cada paso es idempotente por `orderId`.** Reintentar nunca duplica nada.
  3. **Las dos partes convergen solas.** El barrido de pagos reintenta los `release_pending`, y la API suelta lo que no se confirmó a tiempo.

  En lo que importa (dinero y plazas) el resultado es el mismo que hoy. La diferencia es que, durante unos minutos como mucho, puede haber plazas apartadas sin pedido.
- **B frente a C.** C solo gana aislamiento físico, y a cambio cuesta una migración, scripts duplicados y una sesión menos fiable. Para un proyecto con un único MongoDB, B da el 90 % del beneficio con mucho menos coste. Si algún día pagos se despliega aparte, pasar de B a C es solo mover colecciones, porque el código ya no comparte modelos.
- **Secreto compartido frente a token de servicio.** `INTERNAL_API_TOKEN` es lo más simple que funciona y que se puede explicar. La versión correcta a largo plazo es que el auth emita un JWT de cliente (`client_credentials`) que la API valide con el JWKS. Está en la lista de mejoras siguientes (n.º 12) y no cambia el diseño.

## Consecuencias

**Se vuelve más fácil:**

- Crecer en pagos (entradas, check-in, ventas, reembolsos, correos, reconciliación) sin tocar la API.
- Guardar las claves de Stripe y del QR en un solo `.env`, sin que la API las vea.
- Probar el dinero de forma aislada: `fakeStripe` y `fakeStockClient` con fallos programados.
- Explicar la arquitectura: cuatro servicios con el mismo patrón y una dependencia en un solo sentido.

**Se vuelve más difícil:**

- Hay un servicio más que arrancar, configurar (`INTERNAL_API_TOKEN` en dos `.env`) y documentar.
- Depurar exige seguir una compra entre gateway, pagos, API y Stripe. Por eso el `X-Request-Id` se propaga a `/internal` y a la metadata de Stripe (mejora n.º 11, dentro).
- El contrato de `/internal` se puede romper sin que nadie se dé cuenta. Lo evita un test de contrato (`contracts/internal-reservations.json`) que comprueban los dos lados.
- La regla de "dueño por colección" depende de la disciplina. Lo vigila un test en pagos que falla si importa modelos de la API que no sean los de sesión de solo lectura.

**Habrá que revisarlo cuando:**

- Pagos se despliegue en otra máquina o con otra base de datos: pasar a la opción C.
- Haga falta que la API avise a pagos, por ejemplo para cancelar una salida en cascada (mejora n.º 6). Entonces habrá eventos de la API a pagos con una outbox en la API, sin romper la dirección de las llamadas síncronas.
- El secreto compartido se quede corto: cambiarlo por un token de servicio firmado por el auth.

## Próximos pasos

1. [x] Mauro revisa y acepta (o cambia) este ADR.
2. [ ] Fase 1: esqueleto de `moto-routes-payment`, gateway y `SERVICES`.
3. [ ] Fase 2: `seat_reservations` y `/internal/reservations*` en la API, con su contrato.
4. [ ] Fases 3-10 según `prompt-stripe-payment.md`.
