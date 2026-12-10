// Entorno de producción. `ng serve` lo sustituye por environment.development.ts.
// La web reenvía /api a la API desde el mismo origen, como el panel.
export const environment = {
  production: true,
  /** URL base de la API, sin barra final. La web pública solo usa /api/shop. */
  apiUrl: '/api',
  /** Tiempo máximo de espera de una petición, en milisegundos. */
  apiTimeout: 10_000,
  /** URL base del servidor de IA (moto-routes-ai), sin barra final. Va por el mismo origen, como /api. */
  aiUrl: '/ai',
  /** Lo que se espera a los textos IA: escribirlos lleva más que una consulta normal. */
  aiTimeout: 75_000,
  /** URL base del servicio de auth (moto-routes-auth): login, registro, refresh y logout de los clientes. */
  authUrl: '/auth',
  /** URL base del servicio de pagos (moto-routes-payment): los pedidos y el pago con Stripe. Mismo origen. */
  paymentsUrl: '/payments',
  /** Clave publicable de Stripe (modo de prueba). Es pública: va en la web para pintar el
   * formulario de pago. La secreta (sk_test_...) nunca va aquí: solo en el .env del servicio de pagos. */
  stripePublishableKey: 'pk_test_51UkRp3ANBf6lhHKnsnc4LKe6EUZ6VBIelweC1UA4hKiyl3MnMcG3jkHvFR4RxuSDzZY5B6KhuOQFCA4BBcw4QF6g00E9EV9owc',
};
