import { createCipheriv, createDecipheriv, randomBytes } from "node:crypto";

/*
 * Cifrado de datos personales (el número del documento del perfil) con AES-256-GCM: cifra y además
 * detecta cualquier cambio en lo guardado (el tag). La clave es PII_ENCRYPTION_KEY (config/pii.js).
 *
 * Formato guardado: "iv.tag.cifrado", las tres partes en base64url. El IV (12 bytes) es nuevo en cada
 * cifrado: el mismo número cifrado dos veces da dos textos distintos.
 *
 * aad (opcional): un dato que no se cifra pero queda atado al cifrado, como el userId del perfil. Con
 * otro aad no se descifra: copiar el documento cifrado de un perfil a otro no sirve de nada.
 */
const ALGORITHM = "aes-256-gcm";
const IV_BYTES = 12;
const TAG_BYTES = 16;
export const PII_KEY_BYTES = 32;

function assertKey(key) {
  if (!Buffer.isBuffer(key) || key.length !== PII_KEY_BYTES) {
    throw new Error(`The encryption key must be ${PII_KEY_BYTES} bytes`);
  }
}

/** Cifra un texto: "iv.tag.cifrado" */
export function encrypt(plain, key, aad) {
  assertKey(key);
  const iv = randomBytes(IV_BYTES);
  const cipher = createCipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  if (aad !== undefined) cipher.setAAD(Buffer.from(String(aad), "utf8"));
  const encrypted = Buffer.concat([cipher.update(String(plain), "utf8"), cipher.final()]);
  return [iv, cipher.getAuthTag(), encrypted].map((part) => part.toString("base64url")).join(".");
}

/** Descifra lo que dio encrypt. Lanza si el texto, la clave o el aad no son los mismos */
export function decrypt(stored, key, aad) {
  assertKey(key);
  const parts = String(stored).split(".");
  if (parts.length !== 3) throw new Error("Invalid encrypted value");
  const [iv, tag, encrypted] = parts.map((part) => Buffer.from(part, "base64url"));
  if (iv.length !== IV_BYTES || tag.length !== TAG_BYTES) throw new Error("Invalid encrypted value");

  const decipher = createDecipheriv(ALGORITHM, key, iv, { authTagLength: TAG_BYTES });
  if (aad !== undefined) decipher.setAAD(Buffer.from(String(aad), "utf8"));
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(encrypted), decipher.final()]).toString("utf8");
}
