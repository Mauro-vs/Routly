/*
 * Qué rutas exigen sesión en la puerta. Sale de las rutas reales de la API, de auth y de pagos (y un test,
 * policies.test.js, las lee y falla si alguna no encaja): si cambian allí, hay que cambiarlo aquí.
 *
 * La gateway solo mira si el token es auténtico. El rol, la propiedad del recurso, la lista negra
 * y el tokenVersion los sigue comprobando la API: un rider que pide /api/users pasa la puerta y la
 * API le responde 403.
 *
 * Lo que no está aquí es público: los GET de /api (incluidos /api/shop, salvo "mi opinión", las
 * fotos de las opiniones en /api/uploads y /api/docs; el carrito, los pedidos y las reservas no, que van siempre con sesión),
 * el login, el registro, el refresh y el logout de auth, su JWKS, la IA (salvo /ai/admin) y los
 * /health. Y las excepciones de PUBLIC, que ganan a la tabla: de pagos, todo pide sesión salvo el
 * webhook de Stripe, la clave pública de los QR y su salud.
 *
 * /internal no está en ninguna tabla porque no se reparte: es la API interna que solo usa el servicio
 * de pagos por la red interna, y la gateway responde 404 (app.js).
 */

const WRITE = new Set(["POST", "PUT", "PATCH", "DELETE"]);
const READ = new Set(["GET", "HEAD"]);

export const POLICIES = Object.freeze([
  // Cualquier cambio en la API: crear, editar, activar, borrar, restaurar...
  { name: "api writes", methods: WRITE, path: /^\/api(\/|$)/ },
  // Colecciones privadas enteras: usuarios y roles (solo admin) y el perfil (el propio usuario)
  { name: "api private collections", path: /^\/api\/(users|roles|profile)(\/|$)/ },
  // Las papeleras y los inactivos de cada colección (solo admin)
  { name: "api inactives and trash", methods: READ, path: /^\/api\/[^/]+\/(inactives|deleted)\/?$/ },
  // Las opiniones: leerlas todas es del panel (solo admin); las públicas van por /api/shop
  { name: "api reviews", methods: READ, path: /^\/api\/reviews(\/|$)/ },
  // El carrito: es de quien tiene la sesión, también al leerlo
  { name: "api cart", path: /^\/api\/cart(\/|$)/ },
  // Los pedidos (de quien tiene la sesión) y el listado de reservas (admin y anfitrión), también al leer
  { name: "api orders and bookings", path: /^\/api\/(orders|bookings)(\/|$)/ },
  // Mi opinión de una experiencia o un anfitrión, para el formulario de la tienda
  { name: "api my review", methods: READ, path: /^\/api\/shop\/(experiences|hosts)\/[^/]+\/reviews\/mine\/?$/ },
  // La IA del panel (la salud del producto): solo admin, lo comprueba la API
  { name: "ai admin", path: /^\/ai\/admin(\/|$)/ },
  // Auth: lo que necesita saber quién eres
  { name: "auth me", methods: READ, path: /^\/auth\/me\/?$/ },
  { name: "auth logout all", methods: new Set(["POST"]), path: /^\/auth\/logout-all\/?$/ },
  { name: "auth password", methods: new Set(["PATCH"]), path: /^\/auth\/password\/?$/ },
  // Pagos (moto-routes-payment): todo con sesión, con cualquier método. Lo público, en PUBLIC
  { name: "payments", path: /^\/payments(\/|$)/ },
]);

/*
 * Escrituras que no llevan sesión aunque "api writes" las cubra. Ganan a POLICIES.
 * - El webhook de Stripe: quien llama es Stripe, no un usuario. Lo que prueba que es Stripe es la
 *   firma (Stripe-Signature), que comprueba la API sobre el body tal cual: la gateway lo reenvía
 *   sin tocarlo y no borra esa cabecera (cleanHeaders solo quita las de proxy e identidad).
 */
export const PUBLIC = Object.freeze([
  { name: "stripe webhook", methods: new Set(["POST"]), path: /^\/api\/payments\/webhook\/?$/ },
  // Lo mismo para el webhook del servicio de pagos, adonde se muda en la fase 4
  { name: "payments stripe webhook", methods: new Set(["POST"]), path: /^\/payments\/webhook\/?$/ },
  // La clave pública de los QR: para comprobar una entrada sin conexión, como el JWKS de auth
  { name: "payments jwks", methods: READ, path: /^\/payments\/\.well-known\/jwks\.json$/ },
  // Su salud, como los /health de los demás
  { name: "payments health", methods: READ, path: /^\/payments\/(health|ready)\/?$/ },
]);

const matches = (policy, method, path) => (!policy.methods || policy.methods.has(method)) && policy.path.test(path);

/** Normaliza la ruta como la ve Express: sin query, decodificada y en minúsculas (no distingue). */
function normalize(pathname) {
  let path = pathname.split("?")[0];
  try {
    path = decodeURIComponent(path);
  } catch {
    // Mal codificada: se compara tal cual (la API la rechazará)
  }
  return path.toLowerCase();
}

/** Si esa petición necesita una sesión válida para pasar la puerta. Un OPTIONS (CORS) nunca. */
export function requiresSession(method, pathname) {
  if (method === "OPTIONS") return false;
  const path = normalize(pathname);
  if (PUBLIC.some((policy) => matches(policy, method, path))) return false;
  return POLICIES.some((policy) => matches(policy, method, path));
}
