import { profilePreferences } from "../models/profile.model.js";

/*
 * Reglas del perfil sin base de datos: qué se enseña de él y cuánto está completo. Las usan el perfil
 * propio (/api/profile), la descarga de mis datos y el titular de /internal.
 */

/*
 * Lo que cuenta para "perfil completado" (la barra de Mi cuenta), en el orden en que se pide. buy:
 * lo que hace falta para comprar entradas a tu nombre ("Soy yo" en el checkout): nombre legal y
 * documento (este, salvo que la experiencia no lo pida).
 */
const ITEMS = Object.freeze([
  { field: "photo", has: (user) => Boolean(user?.coverImage) },
  { field: "firstName", buy: true, has: (user, profile) => Boolean(profile?.firstName) },
  { field: "lastName", buy: true, has: (user, profile) => Boolean(profile?.lastName) },
  { field: "document", buy: true, has: (user, profile) => Boolean(profile?.document?.last4) },
  { field: "birthDate", has: (user, profile) => Boolean(profile?.birthDate) },
  { field: "phone", has: (user, profile) => Boolean(profile?.phone) },
  { field: "nationality", has: (user, profile) => Boolean(profile?.nationality) },
  { field: "city", has: (user, profile) => Boolean(profile?.city) },
  { field: "license", has: (user, profile) => Boolean(profile?.license?.category) },
  { field: "experienceLevel", has: (user, profile) => Boolean(profile?.experienceLevel) },
  { field: "emergencyContact", has: (user, profile) => Boolean(profile?.emergencyContact?.phone) },
]);

/**
 * Cuánto está completo un perfil, de 0 a 100, y qué falta:
 *   { percent, missing: ["photo", ...], canBuy, missingToBuy: ["document", ...] }
 * user: el usuario con su coverImage (la foto). profile: su perfil.
 */
export function profileCompleteness(user, profile) {
  const missing = ITEMS.filter((item) => !item.has(user, profile));
  return {
    percent: Math.round(((ITEMS.length - missing.length) * 100) / ITEMS.length),
    missing: missing.map((item) => item.field),
    canBuy: !missing.some((item) => item.buy),
    missingToBuy: missing.filter((item) => item.buy).map((item) => item.field),
  };
}

/**
 * El perfil tal como sale en una respuesta: del documento, solo el tipo, los 4 últimos y si está
 * comprobado (el número cifrado nunca), y las preferencias con las de por defecto en lo que falte.
 */
export function presentProfile(profile) {
  if (!profile) return profile;
  const { document, ...rest } = profile;
  return {
    ...rest,
    ...(document && { document: { type: document.type, last4: document.last4, verifiedAt: document.verifiedAt ?? null } }),
    preferences: profilePreferences(profile),
  };
}

/** El usuario con su perfil presentado y su completitud (las respuestas de /api/profile) */
export function presentOwnUser(user) {
  return { ...user, profile: presentProfile(user.profile), completeness: profileCompleteness(user, user.profile) };
}
