import { CONTRACT_LINES } from "./fakeStockClient.js";

/*
 * Titulares para los checkouts de los tests: uno por plaza de cada línea, escritos a mano y con un DNI
 * válido distinto cada vez (así nunca chocan con DUPLICATE_HOLDER entre pedidos del mismo archivo).
 */
const LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
let next = 10_000_000 + (process.pid % 1000) * 10_000;

/** Un DNI válido (con su letra de control) que no se ha usado en este proceso */
export function newDni() {
  next += 1;
  return `${next}${LETTERS[next % 23]}`;
}

/** Un titular escrito a mano con un DNI nuevo */
export const manualHolder = (overrides = {}) => ({
  fullName: "Ana Titular",
  email: `ana.${next}@example.com`,
  documentType: "dni",
  documentNumber: newDni(),
  ...overrides,
});

/** Los holders del checkout para unas líneas (por defecto, las del contrato): uno por plaza */
export function holdersFor(lines = CONTRACT_LINES, make = () => manualHolder()) {
  return lines.map((line) => ({ departureId: line.departureId, tickets: Array.from({ length: line.seats }, (_, index) => make(line, index)) }));
}
