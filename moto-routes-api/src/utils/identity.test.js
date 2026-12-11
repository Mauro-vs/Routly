import assert from "node:assert/strict";
import { test } from "node:test";
import { checkDocument, documentLast4, normalizeDocument } from "./identity.js";

test("se normaliza: mayúsculas, sin espacios, puntos ni guiones", () => {
  assert.equal(normalizeDocument(" 12.345.678-z "), "12345678Z");
  assert.equal(normalizeDocument("x-1234567-l"), "X1234567L");
  assert.equal(documentLast4("12345678z"), "678Z");
});

test("DNI: 8 cifras y la letra del módulo 23", () => {
  assert.deepEqual(checkDocument("dni", "12345678Z"), { valid: true, number: "12345678Z" });
  assert.deepEqual(checkDocument("dni", "00000000t"), { valid: true, number: "00000000T" });
  assert.deepEqual(checkDocument("dni", "12 345 678-z"), { valid: true, number: "12345678Z" });
  assert.equal(checkDocument("dni", "12345678A").reason, "has a wrong control letter");
  assert.equal(checkDocument("dni", "1234567Z").reason, "must be 8 digits and a letter");
  assert.equal(checkDocument("dni", "X1234567L").valid, false);
});

test("NIE: X, Y o Z (0, 1, 2), 7 cifras y la letra", () => {
  assert.deepEqual(checkDocument("nie", "X1234567L"), { valid: true, number: "X1234567L" });
  assert.deepEqual(checkDocument("nie", "y1234567x"), { valid: true, number: "Y1234567X" });
  assert.equal(checkDocument("nie", "Z1234567R").valid, true);
  assert.equal(checkDocument("nie", "X1234567A").reason, "has a wrong control letter");
  assert.equal(checkDocument("nie", "W1234567L").reason, "must be X, Y or Z, 7 digits and a letter");
  assert.equal(checkDocument("nie", "12345678Z").valid, false);
});

test("pasaporte: de 6 a 9 letras o cifras", () => {
  assert.deepEqual(checkDocument("passport", "paa123456"), { valid: true, number: "PAA123456" });
  assert.equal(checkDocument("passport", "AB123").valid, false);
  assert.equal(checkDocument("passport", "AB12345678").valid, false);
  assert.equal(checkDocument("passport", "AB_12345").valid, false);
});

test("un tipo que no existe no vale", () => {
  assert.equal(checkDocument("carnet", "12345678Z").valid, false);
});
