import { piiKey } from "../config/pii.js";
import { profileRepository } from "../repositories/profile.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import { encrypt } from "../utils/crypto.js";
import { conflict, createError, withCode } from "../utils/errors.js";
import { documentLast4 } from "../utils/identity.js";

/** 503 PII_UNAVAILABLE: sin PII_ENCRYPTION_KEY no se guarda (ni se lee) ningún documento */
export const piiUnavailable = () =>
  withCode(createError("Identity documents are not available right now", 503), "PII_UNAVAILABLE");

/*
 * Los cambios que llegan (ya validados por schemas/profile.schema.js) como se guardan:
 *   - preferences: solo lo que cambia ("preferences.marketing"), el resto se queda
 *   - privacy: la fecha de cada aceptación la pone el servidor. Retirar el consentimiento de datos
 *     (dataProcessingAccepted: false) borra también el documento
 *   - document: { type, number } en claro → cifrado con el userId atado, y sus 4 últimos. Necesita la
 *     clave (503 PII_UNAVAILABLE) y el consentimiento, ya dado o en esta misma petición (409
 *     DOCUMENT_CONSENT_REQUIRED)
 */
async function toStored(userId, { document, privacy, preferences, ...rest }, now = new Date()) {
  const changes = { ...rest };

  for (const [name, value] of Object.entries(preferences ?? {})) changes[`preferences.${name}`] = value;

  if (privacy?.termsAccepted) changes["privacy.termsAcceptedAt"] = now;
  if (privacy?.dataProcessingAccepted === true) changes["privacy.dataProcessingAcceptedAt"] = now;
  if (privacy?.dataProcessingAccepted === false) {
    if (document) throw consentRequired();
    changes["privacy.dataProcessingAcceptedAt"] = null;
    changes.document = null;
  }

  if (document === null) changes.document = null;
  if (document) {
    const key = piiKey();
    if (!key) throw piiUnavailable();
    if (privacy?.dataProcessingAccepted !== true) {
      const current = await profileRepository.findByUserId(userId);
      if (!current?.privacy?.dataProcessingAcceptedAt) throw consentRequired();
    }
    changes.document = {
      type: document.type,
      numberEnc: encrypt(document.number, key, String(userId)),
      last4: documentLast4(document.number),
    };
  }
  return changes;
}

const consentRequired = () =>
  withCode(conflict("Saving an identity document requires accepting its data processing (privacy.dataProcessingAccepted)"), "DOCUMENT_CONSENT_REQUIRED");

/**
 * Los datos del perfil. Solo lo usa userService, que es el dueño del perfil: ningún
 * controller llama aquí. Así todo lo que le pasa a un perfil (crearlo, cambiarlo,
 * eliminarlo, restaurarlo) pasa por un único sitio y queda en el usuario.
 *
 * @param actorId quién hace el cambio (updatedBy): el propio usuario o un admin
 */
export const profileService = {
  // Al dar de alta (el admin no manda documento ni consentimiento: schemas/profile.schema.js)
  async createFor(userId, data = {}, actorId = userId) {
    return profileRepository.create({ ...data, userId, updatedBy: actorId });
  },

  // null si el usuario aún no tiene perfil (lo crea userService.updateProfile)
  async update(userId, data, actorId) {
    return profileRepository.updateByUserId(userId, { ...(await toStored(userId, data)), updatedBy: actorId });
  },

  async removeFor(userId, deletedAt) {
    await profileRepository.softDeleteByUserId(userId, deletedAt);
  },

  async restoreFor(userId) {
    await profileRepository.restoreByUserId(userId);
  },

  /**
   * Crea un perfil vacío a cada usuario que no lo tenga (también a los eliminados, con su
   * deletedAt) y devuelve cuáles. Lo usa la reparación de npm run check:integrity -- --fix.
   */
  async createMissing() {
    const withProfile = await profileRepository.findUserIds();
    const missing = await userRepository.findWithoutIds(withProfile);

    for (const user of missing) {
      await profileRepository.create({ userId: user._id, deletedAt: user.deletedAt ?? null });
    }
    return missing.map(({ _id, email }) => ({ _id, email }));
  },
};
