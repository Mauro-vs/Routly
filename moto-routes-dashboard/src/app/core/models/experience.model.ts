import { BikeSummary } from './bike.model';
import { BaseEntity } from './entity.model';
import { HostSummary } from './host.model';
import { ImageSummary } from './image.model';
import { Rating } from './review.model';

/** Salida guiada que un anfitrión organiza sobre una ruta. */
export interface Experience extends BaseEntity {
  hostId: string;
  host: HostSummary | null;
  routeId: string;
  route: ExperienceRouteSummary | null;
  title: string;
  description?: string;
  meetingPoint?: string;
  /** Código de dos letras: `es`, `en`... */
  language: string;
  /** Horas totales, con paradas. */
  duration: number;
  minParticipants: number;
  maxParticipants: number;
  /** Con qué moto guía el anfitrión. */
  guideBikeId?: string | null;
  guideBike?: BikeSummary | null;
  /** La nota de sus opiniones (la calcula la API) */
  rating?: Rating;
  /** Su foto principal */
  coverImage?: ImageSummary | null;
}

/** Lo que trae una experiencia de su ruta (`populate`). */
interface ExperienceRouteSummary {
  _id: string;
  title: string;
  slug: string;
}

/** Lo que trae una salida de su experiencia (`populate`). */
export type ExperienceSummary = Pick<Experience, '_id' | 'title' | 'slug'>;

export interface ExperiencePayload {
  hostId: string;
  routeId: string;
  title: string;
  description?: string | null;
  meetingPoint?: string | null;
  language?: string;
  duration: number;
  minParticipants?: number;
  maxParticipants: number;
  guideBikeId?: string | null;
}

/** Los mismos límites que la API (EXPERIENCE_LIMITS en experience.model.js). Duración en horas. */
export const EXPERIENCE_LIMITS = {
  titleMin: 2,
  title: 120,
  description: 2000,
  meetingPoint: 200,
  maxParticipants: 100,
  duration: 720,
} as const;

/**
 * Idiomas que ofrece el formulario: los mismos que acepta la API
 * (EXPERIENCE_LANGUAGES en experience.model.js).
 */
export const EXPERIENCE_LANGUAGES: Readonly<Record<string, string>> = {
  es: 'Español',
  en: 'Inglés',
  fr: 'Francés',
  de: 'Alemán',
  it: 'Italiano',
  pt: 'Portugués',
  ca: 'Catalán',
  eu: 'Euskera',
  gl: 'Gallego',
};

/** "Español", o el código en mayúsculas si no está en la lista: "NL". */
export function languageName(code: string): string {
  return EXPERIENCE_LANGUAGES[code] ?? code.toUpperCase();
}
