import assert from "node:assert/strict";
import { readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, it } from "node:test";
import { fileURLToPath } from "node:url";

/*
 * La regla del ADR 0001: cada colección tiene un solo dueño. Pagos nunca importa código de la API ni
 * de auth (se hablan por HTTP), y los únicos modelos de colecciones ajenas son los de la sesión, de
 * solo lectura y sin índices (models/session.models.js). Si alguien se salta la regla, falla aquí.
 */
const SRC = fileURLToPath(new URL(".", import.meta.url));

function sourceFiles(dir = SRC) {
  return readdirSync(dir, { withFileTypes: true }).flatMap((entry) => {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) return sourceFiles(full);
    return entry.name.endsWith(".js") ? [full] : [];
  });
}

const IMPORT = /(?:import|export)\s[^"']*?from\s+["']([^"']+)["']|import\(\s*["']([^"']+)["']\s*\)/g;

describe("dueño por colección (ADR 0001)", () => {
  it("ningún archivo importa código de la API, de auth, de la IA ni de la gateway", () => {
    const wrong = [];
    for (const file of sourceFiles()) {
      for (const match of readFileSync(file, "utf8").matchAll(IMPORT)) {
        const target = match[1] ?? match[2];
        if (/moto-routes-(api|auth|ai|gateway)/.test(target) || (target.startsWith(".") && !path.resolve(path.dirname(file), target).startsWith(SRC))) {
          wrong.push(`${path.relative(SRC, file)} → ${target}`);
        }
      }
    }
    assert.deepEqual(wrong, []);
  });

  it("de las colecciones ajenas solo se leen users, roles y revokedtokens, sin índices", async () => {
    const { SessionUser, SessionRole, SessionRevokedToken } = await import("./models/session.models.js");
    const models = [SessionUser, SessionRole, SessionRevokedToken];
    assert.deepEqual(
      models.map((model) => model.collection.collectionName),
      ["users", "roles", "revokedtokens"],
    );
    for (const model of models) {
      assert.equal(model.schema.get("autoIndex"), false, model.modelName);
      assert.equal(model.schema.get("autoCreate"), false, model.modelName);
      assert.deepEqual(model.schema.indexes(), [], model.modelName);
    }
  });
});
