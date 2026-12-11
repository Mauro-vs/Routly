import { createHmac } from "node:crypto";
import { documentLast4, normalizeDocument } from "./identity.js";

/*
 * Lo que una entrada guarda del documento de su titular: los 4 últimos caracteres (para que el guía lo
 * compare con el documento que le enseñan) y una huella HMAC-SHA256 con DOCUMENT_HASH_PEPPER (para
 * saber si el mismo documento ya tiene entrada en esa salida). El número completo no se guarda nunca:
 * se descarta en cuanto se calcula esto. Sin el secreto la huella no se puede rehacer a partir de los
 * DNI posibles (sería fácil: solo hay cien millones).
 */
export function documentFingerprint(number, pepper) {
  const normalized = normalizeDocument(number);
  return {
    documentLast4: documentLast4(normalized),
    documentHash: createHmac("sha256", pepper).update(normalized).digest("hex"),
  };
}
