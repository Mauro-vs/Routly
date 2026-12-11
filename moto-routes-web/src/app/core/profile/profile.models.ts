import { DocumentType } from '../checkout/checkout.models';

/*
 * Mi perfil (GET y PATCH /api/profile/me): el usuario con su perfil y cuánto está completo. Del
 * documento solo llegan el tipo y los 4 últimos: el número va cifrado en la API y nunca vuelve.
 */
export type ExperienceLevel = 'beginner' | 'intermediate' | 'advanced' | 'expert';
export type LicenseCategory = 'AM' | 'A1' | 'A2' | 'A';
export type Language = 'es' | 'en';

export const EXPERIENCE_LEVEL_LABELS: Readonly<Record<ExperienceLevel, string>> = {
  beginner: 'Empezando',
  intermediate: 'Intermedio',
  advanced: 'Avanzado',
  expert: 'Experto',
};
export const LICENSE_CATEGORIES: readonly LicenseCategory[] = ['AM', 'A1', 'A2', 'A'];

/** Lo que mide la barra de "perfil completado", con su nombre en español */
export const COMPLETENESS_LABELS: Readonly<Record<string, string>> = {
  photo: 'Foto',
  firstName: 'Nombre legal',
  lastName: 'Apellidos',
  document: 'Documento',
  birthDate: 'Fecha de nacimiento',
  phone: 'Teléfono',
  nationality: 'Nacionalidad',
  city: 'Ciudad',
  license: 'Carné de moto',
  experienceLevel: 'Nivel',
  emergencyContact: 'Contacto de emergencia',
};

export interface ProfilePreferences {
  ticketEmails: boolean;
  reminders: boolean;
  marketing: boolean;
  language: Language;
}

export interface Profile {
  bio?: string;
  phone?: string;
  city?: string;
  /** ISO: "1990-05-17T00:00:00.000Z" */
  birthDate?: string;
  experienceLevel?: ExperienceLevel;
  emergencyContact?: { name: string; phone: string };
  firstName?: string;
  lastName?: string;
  /** ISO 3166-1 alfa-2: "ES" */
  nationality?: string;
  license?: { category: LicenseCategory; issuedAt: string };
  document?: { type: DocumentType; last4: string; verifiedAt: string | null };
  preferences: ProfilePreferences;
  privacy?: { termsAcceptedAt?: string; dataProcessingAcceptedAt?: string };
}

export interface Completeness {
  /** 0 a 100 */
  percent: number;
  missing: string[];
  /** Se puede comprar a mi nombre ("Soy yo"): nombre legal y documento */
  canBuy: boolean;
  missingToBuy: string[];
}

export interface MyProfile {
  _id: string;
  name: string;
  email: string;
  role?: string | { name: string } | null;
  coverImage?: { url: string; alt?: string | null } | null;
  profile: Profile | null;
  completeness: Completeness;
}

/**
 * Lo que se manda al cambiar el perfil (PATCH /api/profile/me): solo lo que cambia. null vacía un
 * campo. El documento va en claro una sola vez (la API lo cifra) y con el consentimiento.
 */
export interface ProfilePatch {
  name?: string;
  profile?: {
    bio?: string | null;
    phone?: string | null;
    city?: string | null;
    birthDate?: string | null;
    experienceLevel?: ExperienceLevel | null;
    emergencyContact?: { name: string; phone: string } | null;
    firstName?: string | null;
    lastName?: string | null;
    nationality?: string | null;
    license?: { category: LicenseCategory; issuedAt: string } | null;
    document?: { type: DocumentType; number: string } | null;
    preferences?: Partial<ProfilePreferences>;
    privacy?: { termsAccepted?: true; dataProcessingAccepted?: boolean };
  };
}
