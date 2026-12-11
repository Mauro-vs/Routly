import { piiKey } from "../config/pii.js";
import { profileRepository } from "../repositories/profile.repository.js";
import { userRepository } from "../repositories/user.repository.js";
import { decrypt } from "../utils/crypto.js";
import { conflict, notFound, withCode } from "../utils/errors.js";
import { piiUnavailable } from "./profile.service.js";

/*
 * El titular "Soy yo" del checkout, para el servicio de pagos (GET /internal/users/:userId/holder):
 * el nombre legal, el correo y el documento DESCIFRADO. Es el único sitio de la API que lo descifra, y
 * solo se llega con X-Internal-Token. Pagos no lo guarda: se queda con los 4 últimos y una huella.
 *
 * requireDocument: si la compra lo necesita (alguna experiencia con requiresDocument). Sin lo que
 * haga falta, 409 PROFILE_INCOMPLETE con los campos que faltan en details, como un error de validación.
 */
function profileIncomplete(missing) {
  const error = withCode(conflict("The profile is missing data required to buy tickets"), "PROFILE_INCOMPLETE");
  error.details = missing.map(({ field, message }) => ({ field: `profile.${field}`, message: `profile.${field} ${message}` }));
  return error;
}

export const holderService = {
  async get(userId, { requireDocument = true } = {}) {
    const user = await userRepository.findPlainById(userId);
    if (!user) throw withCode(notFound("User"), "USER_NOT_FOUND");
    const profile = await profileRepository.findWithDocument(userId);

    let document = null;
    let unreadable = false;
    if (profile?.document?.numberEnc) {
      const key = piiKey();
      if (!key) throw piiUnavailable();
      try {
        document = { type: profile.document.type, number: decrypt(profile.document.numberEnc, key, String(userId)) };
      } catch {
        // Otra clave (PII_ENCRYPTION_KEY cambiada) o el dato tocado: hay que volver a pedírselo
        unreadable = true;
        console.warn(`The identity document of user ${userId} cannot be decrypted: it must be entered again`);
      }
    }

    const missing = [];
    if (!profile?.firstName) missing.push({ field: "firstName", message: "is required" });
    if (!profile?.lastName) missing.push({ field: "lastName", message: "is required" });
    if (requireDocument && !document) {
      missing.push({ field: "document", message: unreadable ? "must be entered again" : "is required" });
    }
    if (missing.length > 0) throw profileIncomplete(missing);

    return {
      userId: String(user._id),
      name: user.name,
      email: user.email,
      firstName: profile.firstName,
      lastName: profile.lastName,
      document,
    };
  },
};
