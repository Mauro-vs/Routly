// Los importes se calculan en céntimos (enteros) para no arrastrar errores de coma flotante
// (0.1 + 0.2). Los guardan y enseñan en euros con dos decimales el carrito y los pedidos; Stripe
// cobra en céntimos
export const toCents = (euros) => Math.round(euros * 100);
export const toEuros = (cents) => cents / 100;
