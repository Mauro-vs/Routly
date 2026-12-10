// Los importes se calculan en céntimos (enteros) para no arrastrar errores de coma flotante
// (0.1 + 0.2). Los guardan y enseñan en euros con dos decimales el carrito y las reservas de plazas
// (en céntimos, lo que cobra Stripe en el servicio de pagos)
export const toCents = (euros) => Math.round(euros * 100);
export const toEuros = (cents) => cents / 100;
