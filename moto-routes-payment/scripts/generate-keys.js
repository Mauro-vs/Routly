import { generateKeyPairSync } from "node:crypto";
import { existsSync, mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/*
 * npm run keys: crea el par de claves Ed25519 con el que se firman los QR de las entradas, en keys/
 * (que está en .gitignore).
 *   keys/tickets-private.pem  la privada (PKCS#8): solo la lee este servicio. Nunca se sube ni se copia
 *   keys/tickets-public.pem   la pública (SPKI): por si quieres verla; el check-in usa el JWKS
 *
 * Si ya existen no se tocan (dejarían de valer los QR emitidos). Para rotar: npm run keys -- --force,
 * y antes pon la pública vieja en TICKET_PREVIOUS_PUBLIC_KEY_FILE para que sus QR sigan valiendo.
 */
const keysDir = fileURLToPath(new URL("../keys", import.meta.url));
const privatePath = path.join(keysDir, "tickets-private.pem");
const publicPath = path.join(keysDir, "tickets-public.pem");
const force = process.argv.includes("--force");

if (existsSync(privatePath) && !force) {
  console.log(`Ticket keys already exist in ${keysDir} (use --force to replace them)`);
  process.exit(0);
}

const { privateKey, publicKey } = generateKeyPairSync("ed25519", {
  privateKeyEncoding: { type: "pkcs8", format: "pem" },
  publicKeyEncoding: { type: "spki", format: "pem" },
});

mkdirSync(keysDir, { recursive: true });
// 0600: solo el usuario que arranca el servicio puede leer la privada (en Windows no aplica)
writeFileSync(privatePath, privateKey, { mode: 0o600 });
writeFileSync(publicPath, publicKey);
console.log(`Ed25519 ticket keys written to ${keysDir}`);
