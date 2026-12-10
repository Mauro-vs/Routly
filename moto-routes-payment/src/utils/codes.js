import { randomInt } from "node:crypto";

// Los códigos que se leen en voz alta o se teclean (pedido, entrada), como los SKU de la API
// (moto-routes-api/src/utils/sku.js): RTL-<tipo>-AAMMDD-XXXXX, con la fecha de Madrid del alta

// Crockford Base32: sin I, L, O ni U, para que se pueda leer y dictar sin errores
const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";

export const CODE_PATTERN = /^RTL-[A-Z]{3}-\d{6}-[0-9A-HJKMNP-TV-Z]{5}$/;

const madrid = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", year: "2-digit", month: "2-digit", day: "2-digit" });

export function buildCode(type, date = new Date()) {
  const parts = Object.fromEntries(madrid.formatToParts(date).map((part) => [part.type, part.value]));
  const random = Array.from({ length: 5 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join("");
  return `RTL-${type}-${parts.year}${parts.month}${parts.day}-${random}`;
}

// Céntimos (lo que se guarda) a euros (lo que enseña la web), sin errores de coma flotante
export const toCents = (euros) => Math.round(euros * 100);
export const toEuros = (cents) => cents / 100;
