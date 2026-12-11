/*
 * COPIA de moto-routes-api/src/utils/identity.js (con su test): los titulares que se escriben a mano en
 * el checkout se validan aquí igual que el perfil en la API. Si cambia uno, hay que cambiar el otro.
 *
 * Documentos de identidad: DNI, NIE y pasaporte. Se normalizan (mayúsculas, sin espacios, guiones ni
 * puntos) antes de validarlos y de cifrarlos, así "12.345.678-z" y "12345678Z" son el mismo.
 *
 *   DNI        8 cifras y la letra de control (el número módulo 23)
 *   NIE        X, Y o Z, 7 cifras y la letra de control (X=0, Y=1, Z=2 delante del número)
 *   pasaporte  de 6 a 9 letras o cifras (cada país tiene su formato: no se comprueba más)
 */
export const DOCUMENT_TYPES = Object.freeze(["dni", "nie", "passport"]);

const CONTROL_LETTERS = "TRWAGMYFPDXBNJZSQVHLCKE";
const DNI = /^(\d{8})([A-Z])$/;
const NIE = /^([XYZ])(\d{7})([A-Z])$/;
const PASSPORT = /^[A-Z0-9]{6,9}$/;

/** "12.345.678-z " → "12345678Z" */
export function normalizeDocument(number) {
  return String(number ?? "").toUpperCase().replace(/[\s.\-]/g, "");
}

const controlLetter = (digits) => CONTROL_LETTERS[Number(digits) % 23];

/**
 * Comprueba un documento. Devuelve { valid: true, number } con el número normalizado, o
 * { valid: false, reason } con el motivo en inglés, como el resto de errores de la API.
 */
export function checkDocument(type, rawNumber) {
  const number = normalizeDocument(rawNumber);

  if (type === "dni") {
    const match = DNI.exec(number);
    if (!match) return { valid: false, reason: "must be 8 digits and a letter" };
    if (controlLetter(match[1]) !== match[2]) return { valid: false, reason: "has a wrong control letter" };
    return { valid: true, number };
  }
  if (type === "nie") {
    const match = NIE.exec(number);
    if (!match) return { valid: false, reason: "must be X, Y or Z, 7 digits and a letter" };
    if (controlLetter(`${"XYZ".indexOf(match[1])}${match[2]}`) !== match[3]) {
      return { valid: false, reason: "has a wrong control letter" };
    }
    return { valid: true, number };
  }
  if (type === "passport") {
    if (!PASSPORT.test(number)) return { valid: false, reason: "must be 6 to 9 letters or digits" };
    return { valid: true, number };
  }
  return { valid: false, reason: `type must be one of: ${DOCUMENT_TYPES.join(", ")}` };
}

/** Los 4 últimos caracteres del número normalizado: lo único que se enseña ("···678Z") */
export const documentLast4 = (number) => normalizeDocument(number).slice(-4);
