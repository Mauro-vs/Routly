import { z } from "zod";
import {
  EXPERIENCE_LEVELS,
  LANGUAGES,
  LICENSE_CATEGORIES,
  PHONE_PATTERN,
  PROFILE_LIMITS as LIMITS,
} from "../models/profile.model.js";
import { DOCUMENT_TYPES, checkDocument } from "../utils/identity.js";
import { cannotChange, clearable } from "./common.schema.js";

// El perfil no tiene endpoints de crear ni eliminar: llega dentro del usuario (profile)
// en POST/PATCH /api/users y en PATCH /api/profile/... Todos los campos son opcionales.

// Formato internacional (E.164): "+34600111222"
const phone = z.string().trim().max(LIMITS.phoneMax).regex(PHONE_PATTERN);

// Hace `years` años, a las 00:00 UTC de hoy
function yearsAgo(years) {
  const date = new Date();
  date.setUTCHours(0, 0, 0, 0);
  date.setUTCFullYear(date.getUTCFullYear() - years);
  return date;
}

// Solo el día ("1990-05-17"): sin hora ni zona, se guarda a las 00:00 UTC
const birthDate = z.iso
  .date()
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((date) => date <= yearsAgo(LIMITS.minAge), {
    message: `birthDate must be at least ${LIMITS.minAge} years ago`,
  })
  .refine((date) => date >= new Date("1900-01-01T00:00:00.000Z"), {
    message: "birthDate must be after 1900-01-01",
  });

// Un día que ya ha pasado (o es hoy), desde 1900: la fecha del carné
const pastDay = z.iso
  .date()
  .transform((value) => new Date(`${value}T00:00:00.000Z`))
  .refine((date) => date <= new Date(), { message: "issuedAt cannot be in the future" })
  .refine((date) => date >= new Date("1900-01-01T00:00:00.000Z"), { message: "issuedAt must be after 1900-01-01" });

// Nombre legal: letras (con acentos), espacios, apóstrofos, puntos y guiones ("María José", "O'Neill")
const legalName = z
  .string()
  .trim()
  .min(1)
  .max(LIMITS.legalNameMax)
  .regex(/^\p{L}[\p{L}\p{M}' .-]*$/u);

// Un código de país ISO 3166-1 alfa-2 que exista ("ES", "PT"): Intl conoce el nombre de todos
const regionNames = new Intl.DisplayNames(["en"], { type: "region" });
const nationality = z
  .string()
  .trim()
  .toUpperCase()
  .regex(/^[A-Z]{2}$/)
  // Si no son dos letras ya lo dice el regex (y Intl lanzaría con "ESP")
  .refine((code) => !/^[A-Z]{2}$/.test(code) || regionNames.of(code) !== code, { message: "nationality is not a known country code" });

/*
 * El documento llega en claro ({ type, number }) y aquí solo se valida y se normaliza: lo cifra
 * profileService, que es quien tiene la clave. Nunca se guarda ni se devuelve así.
 */
const identityDocument = z
  .strictObject({
    type: z.enum(DOCUMENT_TYPES),
    number: z.string().max(30),
  })
  .transform((value, ctx) => {
    const result = checkDocument(value.type, value.number);
    if (!result.valid) {
      ctx.addIssue({ code: "custom", path: ["number"], message: `document.number ${result.reason}`, params: { code: "INVALID_DOCUMENT" } });
      return z.NEVER;
    }
    return { type: value.type, number: result.number };
  });

const profileFields = z.strictObject({
  bio: z.string().trim().max(LIMITS.bioMax).optional(),
  phone: phone.optional(),
  city: z.string().trim().max(LIMITS.cityMax).optional(),
  birthDate: birthDate.optional(),
  experienceLevel: z.enum(EXPERIENCE_LEVELS).optional(),
  // Se envía entero: nombre y teléfono
  emergencyContact: z
    .strictObject({
      name: z.string().trim().min(1).max(LIMITS.contactNameMax),
      phone,
    })
    .optional(),
  firstName: legalName.optional(),
  lastName: legalName.optional(),
  nationality: nationality.optional(),
  // Se envía entero: categoría y fecha de expedición
  license: z.strictObject({ category: z.enum(LICENSE_CATEGORIES), issuedAt: pastDay }).optional(),
  document: identityDocument.optional(),
  // Solo lo que cambia: el resto se queda como estaba
  preferences: z
    .strictObject({
      ticketEmails: z.boolean(),
      reminders: z.boolean(),
      marketing: z.boolean(),
      language: z.enum(LANGUAGES),
    })
    .partial()
    .optional(),
  // El consentimiento: la fecha la pone la API. dataProcessingAccepted false lo retira (y borra el
  // documento); las condiciones no se retiran, se aceptan
  privacy: z
    .strictObject({
      termsAccepted: z.literal(true),
      dataProcessingAccepted: z.boolean(),
    })
    .partial()
    .optional(),
});

// Lo que solo cambia el propio usuario: su documento y su consentimiento (un admin no da el
// consentimiento de nadie, ni ve ni escribe su documento)
const OWN_ONLY = ["document", "privacy"];
const NOT_CLEARABLE = ["preferences", "privacy"];

// Al dar de alta un usuario (el admin), sin documento ni consentimiento
export const createProfileSchema = profileFields.omit({ document: true, privacy: true });

// Cualquier campo se vacía enviando null (salvo las preferencias y el consentimiento, que se cambian)
export const updateProfileSchema = profileFields.extend({
  ...clearable(profileFields, ...Object.keys(profileFields.shape).filter((name) => !NOT_CLEARABLE.includes(name))),
  ...cannotChange("_id", "userId", "updatedBy", "deletedAt", "completeness"),
});

// El admin desde /api/users: lo mismo, sin documento ni consentimiento
export const adminUpdateProfileSchema = updateProfileSchema.omit(Object.fromEntries(OWN_ONLY.map((name) => [name, true])));
