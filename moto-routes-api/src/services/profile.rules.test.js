import assert from "node:assert/strict";
import { test } from "node:test";
import { presentProfile, profileCompleteness } from "./profile.rules.js";

test("completitud: vacío, 0 % y no puede comprar; lo que falta para comprar, aparte", () => {
  const empty = profileCompleteness({ coverImage: null }, {});
  assert.equal(empty.percent, 0);
  assert.equal(empty.canBuy, false);
  assert.deepEqual(empty.missingToBuy, ["firstName", "lastName", "document"]);
  assert.equal(empty.missing.length, 11);
});

test("completitud: con nombre legal y documento ya puede comprar; todo, 100 %", () => {
  const buyer = { firstName: "Marta", lastName: "Ruiz", document: { type: "dni", last4: "678Z" } };
  const partial = profileCompleteness({ coverImage: null }, buyer);
  assert.equal(partial.canBuy, true);
  assert.deepEqual(partial.missingToBuy, []);
  assert.equal(partial.percent, 27);

  const full = profileCompleteness(
    { coverImage: { url: "/uploads/x.jpg" } },
    {
      ...buyer,
      birthDate: new Date("1990-05-17"),
      phone: "+34600111222",
      nationality: "ES",
      city: "Jaca",
      license: { category: "A2", issuedAt: new Date("2015-01-01") },
      experienceLevel: "advanced",
      emergencyContact: { name: "Ana", phone: "+34600999888" },
    }
  );
  assert.deepEqual(full, { percent: 100, missing: [], canBuy: true, missingToBuy: [] });
});

test("lo que se enseña: del documento, tipo y 4 últimos; preferencias con las de por defecto", () => {
  const shown = presentProfile({ city: "Jaca", document: { type: "dni", numberEnc: "a.b.c", last4: "678Z" }, preferences: { marketing: true } });
  assert.deepEqual(shown.document, { type: "dni", last4: "678Z", verifiedAt: null });
  assert.deepEqual(shown.preferences, { ticketEmails: true, reminders: true, marketing: true, language: "es" });
  assert.equal(JSON.stringify(shown).includes("numberEnc"), false);
  assert.equal(presentProfile(null), null);
});
