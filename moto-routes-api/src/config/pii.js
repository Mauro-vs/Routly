import { PII_KEY_BYTES } from "../utils/crypto.js";

/*
 * La clave de los datos personales cifrados (el número del documento del perfil):
 *
 *   PII_ENCRYPTION_KEY  32 bytes en base64. Se genera con:
 *                       node -e "console.log(require('crypto').randomBytes(32).toString('base64'))"
 *
 * Sin ella la API arranca, pero guardar un documento da 503 PII_UNAVAILABLE (y leerlo para un
 * titular, también). Mal puesta (otro tamaño), no arranca: mejor parar que cifrar con una clave rota.
 * Si se pierde o se cambia, los documentos guardados ya no se pueden leer: hay que pedirlos de nuevo.
 *
 * Se lee al usarse, no al importar: así los tests ponen la suya antes.
 */
const BASE64 = /^[A-Za-z0-9+/]+={0,2}$/;
let cached;

/** Lee y comprueba la clave a partir de unas variables de entorno. null si no hay. Lanza si no vale */
export function piiKeyFrom(env = process.env) {
  const raw = env.PII_ENCRYPTION_KEY?.trim();
  if (!raw) return null;
  // 32 bytes en base64 son 43 caracteres y un "=" de relleno (que se puede omitir)
  const key = BASE64.test(raw) ? Buffer.from(raw, "base64") : null;
  if (key?.length !== PII_KEY_BYTES) {
    throw new Error(`PII_ENCRYPTION_KEY must be ${PII_KEY_BYTES} bytes in base64 (see .env.example)`);
  }
  return key;
}

/** La clave de process.env, leída una vez (la usan los services) */
export function piiKey() {
  if (cached === undefined) cached = piiKeyFrom();
  return cached;
}
