// npm run seed: carga los datos de ejemplo de la API y de pagos, después de confirmarlo, porque borra
// todas las colecciones de la base de datos del .env de la API (moto_routes, si no se ha cambiado).
//
//   npm run seed              pregunta antes
//   npm run seed -- --yes     sin preguntar
//   npm run seed:reviews      añade opiniones de ejemplo sin borrar nada (no pregunta)
//   npm run seed:payments     solo los pagos de ejemplo (borra pedidos, pagos y entradas; la API no)
//
// Después de los datos de la API carga los de pagos (scripts/seed-payments.mjs), en la misma base de
// datos: la MONGODB_URI del entorno o, si no hay, la de moto-routes-api/.env.
import { readFileSync } from "node:fs";
import path from "node:path";
import readline from "node:readline/promises";
import { ROOT, SERVICES, bold, dirOf, fail, finished, installMissing, mongoAddress, mongoUp, ok, red, run, yellow } from "./lib.mjs";

const api = SERVICES.api;
const onlyPayments = process.argv.includes("--payments");

/** La base de datos de la API: la del entorno o la MONGODB_URI de su .env (solo esa línea) */
function apiDatabaseUri() {
  if (process.env.MONGODB_URI) return process.env.MONGODB_URI;
  try {
    const line = readFileSync(path.join(ROOT, "moto-routes-api", ".env"), "utf8")
      .split(/\r?\n/)
      .find((text) => text.startsWith("MONGODB_URI="));
    return line?.slice("MONGODB_URI=".length).trim() || undefined;
  } catch {
    return undefined;
  }
}

/** Los pagos de ejemplo, coherentes con las plazas que deja el seed de la API */
async function seedPayments() {
  const uri = apiDatabaseUri();
  const code = await finished(run("node scripts/seed-payments.mjs", { env: uri ? { MONGODB_URI: uri } : {} }));
  if (code !== 0) fail(red(`El seed de pagos ha fallado (código ${code}). Revisa el error de arriba.`));
  return code;
}

if (!(await mongoUp())) {
  const { host, port } = mongoAddress();
  fail(red(`MongoDB no responde en ${host}:${port}. Arráncalo antes de cargar los datos.`));
  process.exit(1);
}
if (!(await installMissing([api]))) process.exit(1);

// Las opiniones de ejemplo solo añaden: no hace falta confirmar
if (process.argv.includes("--reviews")) {
  const code = await finished(run("npm run seed:reviews", { cwd: dirOf(api) }));
  if (code === 0) ok("Opiniones de ejemplo añadidas y notas recalculadas.");
  else fail(red(`Las opiniones de ejemplo han fallado (código ${code}). Revisa el error de arriba.`));
  process.exit(code);
}

if (!process.argv.includes("--yes")) {
  const target = process.env.MONGODB_URI ? `MONGODB_URI (${process.env.MONGODB_URI})` : "la base de datos de moto-routes-api/.env (moto_routes, si no la has cambiado)";
  const what = onlyPayments ? `${bold("borra los pedidos, pagos y entradas")}` : `${bold("borra todas las colecciones")}`;
  console.log(yellow(`\nEl seed ${what} de ${target} y carga los datos de ejemplo.`));
  const prompt = readline.createInterface({ input: process.stdin, output: process.stdout });
  const answer = (await prompt.question('¿Seguir? Escribe "si" para confirmar: ')).trim().toLowerCase();
  prompt.close();
  if (answer !== "si" && answer !== "sí") {
    console.log("No se ha tocado nada.");
    process.exit(0);
  }
}

if (onlyPayments) process.exit(await seedPayments());

const apiCode = await finished(run("npm run seed", { cwd: dirOf(api) }));
if (apiCode !== 0) {
  fail(red(`El seed ha fallado (código ${apiCode}). Revisa el error de arriba.`));
  process.exit(apiCode);
}
const code = await seedPayments();
if (code === 0) ok("Datos de ejemplo cargados. Todos los usuarios tienen la contraseña routly-dev-1234 (solo desarrollo).");
process.exit(code);
