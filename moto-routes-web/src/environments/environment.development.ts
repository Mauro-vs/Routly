// Entorno de desarrollo (`ng serve`): /api llega a la API por proxy.conf.json.
export const environment = {
  production: false,
  apiUrl: '/api',
  apiTimeout: 10_000,
  // /ai llega al servidor de IA (moto-routes-ai, puerto 3001) por proxy.conf.json
  aiUrl: '/ai',
  aiTimeout: 75_000,
  // /auth llega al servicio de auth (moto-routes-auth, puerto 3002) por proxy.conf.json
  authUrl: '/auth',
  // Clave publicable de Stripe (modo de prueba): es pública. La secreta solo va en el .env de la API
  stripePublishableKey: 'pk_test_51UkRp3ANBf6lhHKnsnc4LKe6EUZ6VBIelweC1UA4hKiyl3MnMcG3jkHvFR4RxuSDzZY5B6KhuOQFCA4BBcw4QF6g00E9EV9owc',
};
