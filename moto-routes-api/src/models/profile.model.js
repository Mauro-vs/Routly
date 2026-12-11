import mongoose from "mongoose";
import { DOCUMENT_TYPES } from "../utils/identity.js";

// Límites de los campos: los usan este modelo y el esquema de Zod (schemas/profile.schema.js).
// minAge: edad mínima para tener cuenta (fecha de nacimiento)
export const PROFILE_LIMITS = Object.freeze({
  bioMax: 500,
  phoneMax: 16,
  cityMax: 100,
  contactNameMax: 100,
  minAge: 14,
  legalNameMax: 60,
});

// Carné de moto (de menos a más): AM ciclomotor, A1 hasta 125 cc, A2 hasta 35 kW, A sin límite
export const LICENSE_CATEGORIES = Object.freeze(["AM", "A1", "A2", "A"]);
export const LANGUAGES = Object.freeze(["es", "en"]);

// Lo que se guarda si el usuario no ha dicho nada: los correos de sus entradas y los recordatorios
// sí; publicidad, no (tiene que pedirla él)
export const DEFAULT_PREFERENCES = Object.freeze({ ticketEmails: true, reminders: true, marketing: false, language: "es" });

export const EXPERIENCE_LEVELS = Object.freeze(["beginner", "intermediate", "advanced", "expert"]);

// Teléfono en formato internacional E.164: "+34600111222" (de 8 a 15 dígitos)
export const PHONE_PATTERN = /^\+[1-9]\d{7,14}$/;

const emergencyContactSchema = new mongoose.Schema(
  {
    name: { type: String, required: true, trim: true, maxlength: PROFILE_LIMITS.contactNameMax },
    phone: { type: String, required: true, trim: true, match: PHONE_PATTERN },
  },
  { _id: false }
);

/*
 * El documento de identidad. El número completo solo existe cifrado (numberEnc, utils/crypto.js, con
 * el userId atado): nunca sale en ninguna respuesta (select: false y el populate lo quita). Lo único
 * que se enseña es el tipo y los 4 últimos caracteres. Solo lo descifra GET /internal/users/:id/holder,
 * para el servicio de pagos.
 */
const documentSchema = new mongoose.Schema(
  {
    type: { type: String, enum: DOCUMENT_TYPES, required: true },
    numberEnc: { type: String, required: true, select: false },
    last4: { type: String, required: true, minlength: 4, maxlength: 4 },
    // Para cuando alguien lo compruebe a mano (el guía o el admin): aún no lo pone nadie
    verifiedAt: { type: Date },
  },
  { _id: false }
);

const licenseSchema = new mongoose.Schema(
  {
    category: { type: String, enum: LICENSE_CATEGORIES, required: true },
    issuedAt: { type: Date, required: true },
  },
  { _id: false }
);

const preferencesSchema = new mongoose.Schema(
  {
    ticketEmails: { type: Boolean, default: DEFAULT_PREFERENCES.ticketEmails },
    reminders: { type: Boolean, default: DEFAULT_PREFERENCES.reminders },
    marketing: { type: Boolean, default: DEFAULT_PREFERENCES.marketing },
    language: { type: String, enum: LANGUAGES, default: DEFAULT_PREFERENCES.language },
  },
  { _id: false }
);

// Cuándo aceptó cada cosa (lo pone la API, nunca llega del cliente). Sin dataProcessingAcceptedAt no
// se guarda ningún documento, y retirarlo lo borra
const privacySchema = new mongoose.Schema(
  {
    termsAcceptedAt: { type: Date },
    dataProcessingAcceptedAt: { type: Date },
  },
  { _id: false }
);

/**
 * Datos extendidos de un usuario (User 1 → 1 Profile). El perfil depende del usuario y
 * el usuario no sabe nada del perfil. No tiene vida propia: lo crea, lo cambia, lo
 * elimina y lo restaura siempre userService, y por eso no lleva los plugins de estado
 * ni de soft delete. Su deletedAt es el del usuario. La foto es la coverImage del usuario, y
 * sus motos están en su garaje (bikes).
 *
 * Todos los campos son opcionales: el perfil se crea vacío con el usuario. Lo que hace falta para
 * comprar (nombre legal y documento) lo mide profileCompleteness (services/profile.rules.js).
 */
const profileSchema = new mongoose.Schema(
  {
    userId: { type: mongoose.Schema.Types.ObjectId, ref: "User", required: true, unique: true, immutable: true },
    bio: { type: String, trim: true, maxlength: PROFILE_LIMITS.bioMax },
    phone: { type: String, trim: true, match: PHONE_PATTERN },
    city: { type: String, trim: true, maxlength: PROFILE_LIMITS.cityMax },
    birthDate: { type: Date },
    experienceLevel: { type: String, enum: EXPERIENCE_LEVELS },
    emergencyContact: { type: emergencyContactSchema },
    // Nombre legal, como en el documento (el name del usuario sigue siendo el nombre visible)
    firstName: { type: String, trim: true, maxlength: PROFILE_LIMITS.legalNameMax },
    lastName: { type: String, trim: true, maxlength: PROFILE_LIMITS.legalNameMax },
    document: { type: documentSchema },
    license: { type: licenseSchema },
    // ISO 3166-1 alfa-2: "ES"
    nationality: { type: String, uppercase: true, match: /^[A-Z]{2}$/ },
    // Los perfiles de antes no la tienen: quien la lee usa DEFAULT_PREFERENCES (profilePreferences)
    preferences: { type: preferencesSchema, default: () => ({}) },
    privacy: { type: privacySchema },
    // Quién hizo el último cambio: el propio usuario o un admin
    updatedBy: { type: mongoose.Schema.Types.ObjectId, ref: "User" },
    // Lo pone userService al eliminar el usuario, con el mismo valor que el suyo
    deletedAt: { type: Date, default: null },
  },
  { timestamps: true }
);

export const Profile = mongoose.model("Profile", profileSchema);

/** Las preferencias de un perfil, con las de por defecto en lo que no tenga (perfiles de antes) */
export const profilePreferences = (profile) => ({ ...DEFAULT_PREFERENCES, ...(profile?.preferences ?? {}) });
