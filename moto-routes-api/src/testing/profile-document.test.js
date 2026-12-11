import assert from "node:assert/strict";
import { after, before, test } from "node:test";
import { Profile } from "../models/profile.model.js";
import { TEST_PASSWORD, fieldMessage, seedBasics, startApi } from "./app.js";

/*
 * El perfil completo (fase 5): nombre legal, documento cifrado con su consentimiento, carné,
 * nacionalidad, preferencias, completitud y descargar mis datos.
 */
let api;
let data;
before(async () => {
  api = await startApi("profiledoc");
  data = await seedBasics(api);
});
after(() => api?.stop());

let count = 0;
async function newRider() {
  count += 1;
  const email = `doc${count}@example.com`;
  const user = (await api.post("/users", { name: `Rider Doc ${count}`, email, password: TEST_PASSWORD, roleId: data.rider._id })).body;
  const client = await api.loginAs(email);
  return { user, client };
}

const DOCUMENT = { type: "dni", number: "12.345.678-z" };
const CONSENT = { dataProcessingAccepted: true };

test("nombre legal, nacionalidad, carné y preferencias; la completitud sube", async () => {
  const { client } = await newRider();
  const before = (await client.get("/profile/me")).body;
  assert.equal(before.completeness.percent, 0);
  assert.equal(before.completeness.canBuy, false);
  assert.deepEqual(before.profile.preferences, { ticketEmails: true, reminders: true, marketing: false, language: "es" });

  const response = await client.patch("/profile/me", {
    profile: {
      firstName: " María José ",
      lastName: "O'Neill-Pérez",
      nationality: "es",
      license: { category: "A2", issuedAt: "2015-06-01" },
      preferences: { marketing: true },
    },
  });
  assert.equal(response.status, 200);
  assert.equal(response.body.profile.firstName, "María José");
  assert.equal(response.body.profile.nationality, "ES");
  assert.deepEqual(response.body.profile.license, { category: "A2", issuedAt: "2015-06-01T00:00:00.000Z" });
  assert.equal(response.body.profile.preferences.marketing, true);
  assert.equal(response.body.completeness.percent, 36);
  assert.deepEqual(response.body.completeness.missingToBuy, ["document"]);

  // Las preferencias cambian de una en una: lo demás se queda
  const again = await client.patch("/profile/me", { profile: { preferences: { language: "en" } } });
  assert.deepEqual(again.body.profile.preferences, { ticketEmails: true, reminders: true, marketing: true, language: "en" });
});

test("datos no válidos: 400 con el campo", async () => {
  const { client } = await newRider();
  const cases = [
    [{ nationality: "XX" }, "profile.nationality", "nationality is not a known country code"],
    [{ nationality: "ESP" }, "profile.nationality", "profile.nationality has an invalid format"],
    [{ firstName: "Marta123" }, "profile.firstName", "profile.firstName has an invalid format"],
    [{ license: { category: "B", issuedAt: "2015-01-01" } }, "profile.license.category", "profile.license.category must be one of: AM, A1, A2, A"],
    [{ license: { category: "A", issuedAt: "2999-01-01" } }, "profile.license.issuedAt", "issuedAt cannot be in the future"],
    [{ preferences: { marketing: "sí" } }, "profile.preferences.marketing", "profile.preferences.marketing must be a valid boolean"],
    [{ privacy: { termsAccepted: false } }, "profile.privacy.termsAccepted", null],
    [{ preferences: null }, "profile.preferences", null],
  ];
  for (const [profile, field, message] of cases) {
    const response = await client.patch("/profile/me", { profile });
    assert.equal(response.status, 400, JSON.stringify(profile));
    if (message) assert.equal(fieldMessage(response, field), message);
    else assert.ok(response.body.details.some((detail) => detail.field === field), JSON.stringify(response.body));
  }
});

test("documento: se valida la letra; INVALID_DOCUMENT", async () => {
  const { client } = await newRider();
  const response = await client.patch("/profile/me", { profile: { document: { type: "dni", number: "12345678A" }, privacy: CONSENT } });
  assert.equal(response.status, 400);
  assert.equal(response.body.code, "INVALID_DOCUMENT");
  assert.equal(fieldMessage(response, "profile.document.number"), "document.number has a wrong control letter");
});

test("documento sin consentimiento: 409 DOCUMENT_CONSENT_REQUIRED y no se guarda", async () => {
  const { user, client } = await newRider();
  const response = await client.patch("/profile/me", { profile: { document: DOCUMENT } });
  assert.equal(response.status, 409);
  assert.equal(response.body.code, "DOCUMENT_CONSENT_REQUIRED");
  assert.equal((await Profile.findOne({ userId: user._id }).lean()).document, undefined);

  // Retirar y mandar a la vez tampoco
  const both = await client.patch("/profile/me", { profile: { document: DOCUMENT, privacy: { dataProcessingAccepted: false } } });
  assert.equal(both.body.code, "DOCUMENT_CONSENT_REQUIRED");
});

test("documento con consentimiento: se guarda cifrado y solo sale { type, last4 }", async () => {
  const { user, client } = await newRider();
  const response = await client.patch("/profile/me", { profile: { document: DOCUMENT, privacy: { ...CONSENT, termsAccepted: true } } });
  assert.equal(response.status, 200);
  assert.deepEqual(response.body.profile.document, { type: "dni", last4: "678Z", verifiedAt: null });
  assert.ok(response.body.profile.privacy.dataProcessingAcceptedAt);
  assert.ok(response.body.profile.privacy.termsAcceptedAt);
  assert.equal(JSON.stringify(response.body).includes("12345678"), false);
  assert.equal(JSON.stringify(response.body).includes("numberEnc"), false);

  // En la base de datos: cifrado, nunca en claro
  const stored = await Profile.findOne({ userId: user._id }).select("+document.numberEnc").lean();
  assert.match(stored.document.numberEnc, /^[\w-]+\.[\w-]+\.[\w-]+$/);
  assert.equal(stored.document.numberEnc.includes("12345678"), false);
  assert.equal(stored.document.last4, "678Z");
  // Y sin pedirlo, el modelo no lo da
  assert.equal((await Profile.findOne({ userId: user._id }).lean()).document.numberEnc, undefined);

  // Ni en /api/users del admin, ni en el GET
  assert.equal(JSON.stringify((await api.get(`/users/${user._id}`)).body).includes("numberEnc"), false);
  assert.equal(JSON.stringify((await client.get("/profile/me")).body).includes("numberEnc"), false);

  // Con el consentimiento ya dado, se cambia sin volver a mandarlo
  const changed = await client.patch("/profile/me", { profile: { document: { type: "nie", number: "X1234567L" } } });
  assert.deepEqual(changed.body.profile.document, { type: "nie", last4: "567L", verifiedAt: null });
  assert.equal(changed.body.completeness.missingToBuy.includes("document"), false);
});

test("retirar el consentimiento borra el documento; null también lo borra", async () => {
  const { client } = await newRider();
  await client.patch("/profile/me", { profile: { document: DOCUMENT, privacy: CONSENT } });
  const withdrawn = await client.patch("/profile/me", { profile: { privacy: { dataProcessingAccepted: false } } });
  assert.equal(withdrawn.status, 200);
  assert.equal(withdrawn.body.profile.document, undefined);
  assert.equal(withdrawn.body.profile.privacy?.dataProcessingAcceptedAt, undefined);

  await client.patch("/profile/me", { profile: { document: DOCUMENT, privacy: CONSENT } });
  const cleared = await client.patch("/profile/me", { profile: { document: null } });
  assert.equal(cleared.body.profile.document, undefined);
  // El consentimiento se queda: se puede volver a guardar sin pedirlo
  assert.equal((await client.patch("/profile/me", { profile: { document: DOCUMENT } })).status, 200);
});

test("el documento y el consentimiento solo los cambia el propio usuario: 403 al admin", async () => {
  const { user } = await newRider();
  const byProfile = await api.patch(`/profile/${user._id}`, { profile: { document: DOCUMENT, privacy: CONSENT } });
  assert.equal(byProfile.status, 403);
  // Por /api/users ni siquiera es un campo
  const byUsers = await api.patch(`/users/${user._id}`, { profile: { document: DOCUMENT } });
  assert.equal(fieldMessage(byUsers, "profile.document"), "profile.document is not allowed");
  // Lo demás del perfil, sí
  assert.equal((await api.patch(`/profile/${user._id}`, { profile: { firstName: "Corregido" } })).status, 200);
  // Y al dar de alta tampoco llega
  const created = await api.post("/users", { name: "Con Doc", email: "condoc@example.com", password: TEST_PASSWORD, profile: { document: DOCUMENT } });
  assert.equal(fieldMessage(created, "profile.document"), "profile.document is not allowed");
});

test("descargar mis datos: un JSON adjunto, sin el número del documento", async () => {
  const { user, client } = await newRider();
  await client.patch("/profile/me", { profile: { firstName: "Exporta", lastName: "Datos", document: DOCUMENT, privacy: CONSENT } });

  const response = await fetch(`${api.base}/profile/me/export`, { headers: { authorization: `Bearer ${client.token}` } });
  assert.equal(response.status, 200);
  assert.match(response.headers.get("content-disposition"), /attachment; filename="routly-mis-datos-\d{4}-\d{2}-\d{2}\.json"/);
  assert.equal(response.headers.get("cache-control"), "no-store");
  const text = await response.text();
  const exported = JSON.parse(text);
  assert.equal(exported.exportVersion, 1);
  assert.equal(exported.user._id, user._id);
  assert.equal(exported.user.email, user.email);
  assert.equal(exported.profile.firstName, "Exporta");
  assert.deepEqual(exported.profile.document, { type: "dni", last4: "678Z", verifiedAt: null });
  assert.deepEqual(exported.bikes, []);
  assert.equal(exported.host, null);
  assert.ok(Array.isArray(exported.reviews));
  assert.equal(text.includes("12345678"), false);
  assert.equal(text.includes("numberEnc"), false);

  assert.equal((await api.anonymous.get("/profile/me/export")).status, 401);
});
