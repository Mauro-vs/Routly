import { generateKeyPairSync, randomUUID } from "node:crypto";
import { createLocalJWKSet, SignJWT } from "jose";
import { createApp } from "../app.js";
import { loadConfig } from "../config/env.js";
import { loadTicketKeys } from "../config/keys.js";

/*
 * Ayudas de los tests, sin red ni MongoDB: claves de prueba generadas al vuelo (nunca las de keys/),
 * la configuración de test, una sesión en memoria y la app escuchando en un puerto libre.
 */

process.env.NODE_ENV ??= "test";

// La clave con la que "auth" firma los tokens de los tests (RS256), y su JWKS
const sessionPair = generateKeyPairSync("rsa", { modulusLength: 2048 });
export const SESSION_KID = "test-session-key";
export const SESSION_JWKS = Object.freeze({
  keys: [{ ...sessionPair.publicKey.export({ format: "jwk" }), kid: SESSION_KID, alg: "RS256", use: "sig" }],
});
// Otra clave que el servicio no conoce: un token firmado con ella no vale
export const otherSessionKey = generateKeyPairSync("rsa", { modulusLength: 2048 }).privateKey;

// La clave de los QR de los tests (Ed25519), en PEM como la de keys/
export const ticketPem = () =>
  generateKeyPairSync("ed25519", { privateKeyEncoding: { type: "pkcs8", format: "pem" }, publicKeyEncoding: { type: "spki", format: "pem" } });
const testTicketPem = ticketPem().privateKey;

// La huella de los documentos de los tests
export const TEST_PEPPER = "test-document-pepper-0123456789abcdef";
export const testConfig = (env = {}) =>
  loadConfig({ NODE_ENV: "test", TICKET_PRIVATE_KEY: testTicketPem, DOCUMENT_HASH_PEPPER: TEST_PEPPER, ...env });

/**
 * Usuarios, roles y lista negra en memoria, con la forma de repositories/session.repository.js.
 * seed.user({ role, isActive, roleActive, tokenVersion }) crea uno y devuelve su id.
 */
export function createMemorySessions() {
  const users = new Map();
  const revoked = new Set();
  let counter = 0;
  return {
    seed: {
      user({ role = "rider", isActive = true, roleActive = true, tokenVersion = 0, name = "Marta", email } = {}) {
        const id = (++counter).toString(16).padStart(24, "a");
        users.set(id, { id, name, email: email ?? `user${counter}@routly.dev`, isActive, tokenVersion, role: { name: role, isActive: roleActive } });
        return id;
      },
      revoke(jti) {
        revoked.add(jti);
      },
      update(id, changes) {
        Object.assign(users.get(id), changes);
      },
    },
    sessions: {
      async findUser(id) {
        const user = users.get(id);
        return user ? structuredClone(user) : null;
      },
      async isRevoked(jti) {
        return revoked.has(jti);
      },
    },
  };
}

/**
 * Un token de acceso como los de auth para un usuario. options cambia lo que haga falta para
 * probar uno que no vale: expiresIn, issuer, audience, key, kid, tokenVersion, jti...
 */
export function signSessionToken(
  userId,
  { role = "rider", tokenVersion = 0, expiresIn = 900, issuer = "routly-auth", audience = "routly", key = sessionPair.privateKey, kid = SESSION_KID, jti = randomUUID() } = {}
) {
  const now = Math.floor(Date.now() / 1000);
  return new SignJWT({ role, tv: tokenVersion, sid: randomUUID() })
    .setProtectedHeader({ alg: "RS256", kid, typ: "JWT" })
    .setSubject(userId)
    .setIssuer(issuer)
    .setAudience(audience)
    .setIssuedAt(now)
    .setExpirationTime(now + expiresIn)
    .setJti(jti)
    .sign(key);
}

/**
 * Arranca la app en un puerto libre. database y stockClient dicen si están "up" (por defecto, sí).
 * stockClient: uno entero (testing/fakeStockClient.js) para los tests con MongoDB (testing/db.js).
 * Devuelve { base, request(path, init), memory, ticketKeys, close() }.
 */
export async function startApp({ env = {}, config = testConfig(env), databaseUp = true, apiUp = true, sessionKeySet, stockClient, stripe = null } = {}) {
  const ticketKeys = await loadTicketKeys(config.tickets);
  const memory = createMemorySessions();
  const app = createApp({
    config,
    ticketKeys,
    sessionKeySet: sessionKeySet ?? createLocalJWKSet(SESSION_JWKS),
    sessions: memory.sessions,
    database: { isUp: async () => databaseUp },
    stockClient: stockClient ?? { isUp: async () => apiUp },
    stripe,
  });
  const server = await new Promise((resolve) => {
    const listening = app.listen(0, "127.0.0.1", () => resolve(listening));
  });
  const base = `http://127.0.0.1:${server.address().port}`;
  return {
    base,
    memory,
    ticketKeys,
    async request(path, init = {}) {
      const response = await fetch(`${base}${path}`, init);
      const text = await response.text();
      let body = text;
      try {
        body = JSON.parse(text);
      } catch {
        // No es JSON
      }
      return { status: response.status, headers: response.headers, body };
    },
    close: () => new Promise((resolve) => server.close(resolve)),
  };
}
