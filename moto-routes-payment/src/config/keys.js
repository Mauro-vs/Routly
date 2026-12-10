import { createPrivateKey, createPublicKey } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { calculateJwkThumbprint } from "jose";

/*
 * Las claves con las que se firman los QR de las entradas (EdDSA con Ed25519: firmas cortas, así el
 * QR es pequeño y se lee bien desde el móvil). La privada solo la tiene este servicio; la pública
 * sale en el JWKS (/payments/.well-known/jwks.json) para comprobar un QR sin conexión.
 *
 * El kid es la huella de la clave pública (RFC 7638): cambia solo si cambia la clave. Al rotar, la
 * anterior sigue publicada hasta que caducan sus QR.
 *
 * No son las claves de la sesión: esas son de auth (RS256) y este servicio solo las comprueba.
 */
export const TICKET_ALGORITHM = "EdDSA";

const serviceRoot = fileURLToPath(new URL("../..", import.meta.url));

function readPem(file, label) {
  const fullPath = path.resolve(serviceRoot, file);
  try {
    return readFileSync(fullPath, "utf8");
  } catch {
    throw new Error(`${label} not found at ${fullPath} (run npm run keys, or set TICKET_PRIVATE_KEY)`);
  }
}

function assertEd25519(key, label) {
  if (key.asymmetricKeyType !== "ed25519") throw new Error(`${label} must be an Ed25519 key`);
}

// La parte pública en JWK, con lo justo: nunca d (eso sería la privada)
async function publicJwk(key) {
  const publicKey = key.type === "public" ? key : createPublicKey(key);
  const { kty, crv, x } = publicKey.export({ format: "jwk" });
  const jwk = { kty, crv, x };
  return Object.freeze({ ...jwk, kid: await calculateJwkThumbprint(jwk), alg: TICKET_ALGORITHM, use: "sig" });
}

/**
 * Carga la clave privada de los QR (del entorno o de su archivo) y, si la hay, la pública anterior.
 * Devuelve { privateKey, kid, jwks }. Lanza un Error legible si falta o no vale.
 */
export async function loadTicketKeys(ticketsConfig) {
  const pem = ticketsConfig.privateKey ?? readPem(ticketsConfig.privateKeyFile, "Ticket private key");

  let privateKey;
  try {
    privateKey = createPrivateKey(pem);
  } catch {
    throw new Error("Ticket private key is not a valid PEM private key");
  }
  assertEd25519(privateKey, "Ticket private key");

  const current = await publicJwk(privateKey);
  const keys = [current];

  if (ticketsConfig.previousPublicKeyFile) {
    let previous;
    try {
      previous = createPublicKey(readPem(ticketsConfig.previousPublicKeyFile, "Previous ticket public key"));
    } catch (error) {
      throw error.message.includes("not found") ? error : new Error("Previous ticket public key is not a valid PEM");
    }
    assertEd25519(previous, "Previous ticket public key");
    const jwk = await publicJwk(previous);
    if (jwk.kid !== current.kid) keys.push(jwk);
  }

  return Object.freeze({ privateKey, kid: current.kid, jwks: Object.freeze({ keys: Object.freeze(keys) }) });
}
