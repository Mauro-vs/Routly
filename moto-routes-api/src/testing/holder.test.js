import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { after, before, test } from "node:test";
import mongoose from "mongoose";
import { z } from "zod";
import { Profile } from "../models/profile.model.js";
import { User } from "../models/user.model.js";
import { TEST_PASSWORD, seedBasics, startApi } from "./app.js";

/*
 * GET /internal/users/:userId/holder: el titular "Soy yo" para el servicio de pagos, con el documento
 * descifrado. Comprueba el contrato (contracts/internal-holder.json) igual que contract.test.js: los
 * ejemplos cumplen los esquemas y la API responde lo mismo, con los mismos ids que los ejemplos.
 */
const contract = JSON.parse(readFileSync(new URL("../../../contracts/internal-holder.json", import.meta.url), "utf8"));
const examples = Object.fromEntries(contract.endpoints.holder.examples.map((example) => [example.name, example]));

const holderSchema = z.strictObject({
  data: z.strictObject({
    userId: z.string().regex(/^[0-9a-f]{24}$/),
    name: z.string().min(1),
    email: z.string().email(),
    firstName: z.string().min(1),
    lastName: z.string().min(1),
    document: z.strictObject({ type: z.enum(["dni", "nie", "passport"]), number: z.string().min(6) }).nullable(),
  }),
});
const errorSchema = z.strictObject({
  statusCode: z.number().int(),
  error: z.string(),
  message: z.string(),
  code: z.string().regex(/^[A-Z_]+$/),
  details: z.array(z.strictObject({ field: z.string(), message: z.string() })).optional(),
});

let api;
let data;
before(async () => {
  api = await startApi("holder");
  data = await seedBasics(api);

  // Los tres usuarios de los ejemplos, con sus mismos ids
  const users = [
    ["6710a1b2c3d4e5f6a7b8c901", "Marta Ruiz", "marta@example.com"],
    ["6710a1b2c3d4e5f6a7b8c902", "Luis Pardo", "luis@example.com"],
    ["6710a1b2c3d4e5f6a7b8c903", "Sin Datos", "sindatos@example.com"],
  ];
  for (const [id, name, email] of users) {
    await User.create({ _id: new mongoose.Types.ObjectId(id), name, email, passwordHash: "x", roleId: data.rider._id });
    await Profile.create({ userId: id });
  }
  const marta = await api.loginAs("marta@example.com");
  const saved = await marta.patch("/profile/me", {
    profile: { firstName: "Marta", lastName: "Ruiz Gómez", document: { type: "dni", number: "12345678z" }, privacy: { dataProcessingAccepted: true } },
  });
  assert.equal(saved.status, 200);
  const luis = await api.loginAs("luis@example.com");
  await luis.patch("/profile/me", { profile: { firstName: "Luis", lastName: "Pardo" } });
});
after(() => api?.stop());

const call = (example, headers) => {
  const query = new URLSearchParams(example.request.query).toString();
  return api.internal("GET", `/users/${example.request.params.userId}/holder${query ? `?${query}` : ""}`, undefined, headers);
};

test("el contrato es coherente: cada ejemplo cumple su esquema", () => {
  for (const example of Object.values(examples)) {
    const schema = example.response.status < 300 ? holderSchema : errorSchema;
    assert.doesNotThrow(() => schema.parse(example.response.body), example.name);
  }
});

test("la API responde lo que dice cada ejemplo del contrato", async () => {
  for (const example of Object.values(examples)) {
    const response = await call(example);
    assert.equal(response.status, example.response.status, example.name);
    assert.deepEqual(response.body, example.response.body, example.name);
  }
});

test("sin X-Internal-Token (o con otro), 401: el documento no sale", async () => {
  const example = examples.complete;
  assert.equal((await call(example, {})).status, 401);
  assert.equal((await call(example, { "x-internal-token": "otro-token-de-32-caracteres-o-mas!!" })).status, 401);
  // Y por la API pública no existe
  const response = await fetch(`${api.origin}/api/users/${example.request.params.userId}/holder`, {
    headers: { authorization: `Bearer ${api.token}` },
  });
  assert.equal(response.status, 404);
});

test("un documento cifrado para otro usuario (copiado) no se descifra: hay que volver a escribirlo", async () => {
  const marta = await Profile.findOne({ userId: "6710a1b2c3d4e5f6a7b8c901" }).select("+document.numberEnc").lean();
  const thief = (await api.post("/users", { name: "Copia Doc", email: "copia@example.com", password: TEST_PASSWORD, roleId: data.rider._id })).body;
  await Profile.updateOne({ userId: thief._id }, { firstName: "Copia", lastName: "Doc", document: marta.document });

  const quiet = console.warn;
  console.warn = () => {};
  try {
    const response = await api.internal("GET", `/users/${thief._id}/holder`);
    assert.equal(response.status, 409);
    assert.equal(response.body.code, "PROFILE_INCOMPLETE");
    assert.deepEqual(response.body.details, [{ field: "profile.document", message: "profile.document must be entered again" }]);
  } finally {
    console.warn = quiet;
  }
});

test("validación: userId que no es un ObjectId o requireDocument raro, 400", async () => {
  assert.equal((await api.internal("GET", "/users/no-es-un-id/holder")).status, 400);
  assert.equal((await api.internal("GET", "/users/6710a1b2c3d4e5f6a7b8c901/holder?requireDocument=si")).status, 400);
});
