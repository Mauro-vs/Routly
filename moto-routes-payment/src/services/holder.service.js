import { createError, withCode } from "../utils/errors.js";
import { documentFingerprint } from "../utils/documentHash.js";

/*
 * Los titulares de las entradas: de lo que llega (schemas/holder.schema.js) a lo que se guarda en cada
 * entrada ({ fullName, email, documentType, documentLast4, documentHash, isBuyer }). El número del
 * documento se usa solo para calcular la huella y se descarta aquí: nunca llega a la base de datos.
 *
 * "Soy yo" (useProfile) se pide a la API (GET /internal/users/:id/holder): el documento del perfil
 * nunca pasa por el navegador.
 */
export const piiUnavailable = () =>
  withCode(createError("Ticket holders cannot be saved right now (DOCUMENT_HASH_PEPPER is not set)", 503), "PII_UNAVAILABLE");

export const duplicateHolder = (field) => {
  const error = withCode(createError("The same identity document cannot have two tickets in the same departure", 409), "DUPLICATE_HOLDER");
  if (field) error.details = [{ field, message: `${field} already has a ticket in this departure` }];
  return error;
};

const fieldOf = (groupIndex, ticketIndex) => `holders.${groupIndex}.tickets.${ticketIndex}`;

export function createHolderService({ stockClient, pepper }) {
  const fingerprint = (document) =>
    document ? { documentType: document.type, ...documentFingerprint(document.number, pepper) } : { documentType: null, documentLast4: null, documentHash: null };

  // "Soy yo": el perfil de la API, sin exigir documento todavía (se sabe al apartar si hace falta)
  async function fromProfile(user, { requestId }) {
    const profile = await stockClient.holder(user.id, { requireDocument: false }, { requestId });
    return {
      fullName: `${profile.firstName} ${profile.lastName}`.trim(),
      email: profile.email.toLowerCase(),
      isBuyer: true,
      ...fingerprint(profile.document),
    };
  }

  const fromInput = (input, buyerEmail) => ({
    fullName: input.fullName,
    email: input.email,
    // A mano con su propio correo también es "él": así ve la entrada como comprador y como titular
    isBuyer: input.email === buyerEmail?.toLowerCase(),
    ...fingerprint(input.document),
  });

  return {
    assertAvailable() {
      if (!pepper) throw piiUnavailable();
    },

    /**
     * Lo que entra en la huella de la Idempotency-Key: los titulares sin el número del documento (con
     * su HMAC en su lugar). Así la misma clave con otro documento es otra petición (422).
     */
    forHash(holders) {
      return holders.map((group) => ({
        departureId: group.departureId.toLowerCase(),
        tickets: group.tickets.map((ticket) =>
          ticket.useProfile
            ? { useProfile: true }
            : { fullName: ticket.fullName, email: ticket.email, document: ticket.document ? fingerprint(ticket.document) : null }
        ),
      }));
    },

    /**
     * Los titulares del checkout ya resueltos, antes de apartar plazas: departureId → [{ holder, field }].
     * Pide el perfil a la API si alguno es "Soy yo" (409 PROFILE_INCOMPLETE sin nombre legal) y no deja
     * el mismo documento dos veces en una salida (409 DUPLICATE_HOLDER).
     */
    async plan(user, holders, { requestId }) {
      const profile = holders.some((group) => group.tickets.some((ticket) => ticket.useProfile)) ? await fromProfile(user, { requestId }) : null;
      const plan = new Map();
      holders.forEach((group, groupIndex) => {
        const seen = new Set();
        const resolved = group.tickets.map((ticket, ticketIndex) => {
          const holder = ticket.useProfile ? { ...profile } : fromInput(ticket, user.email);
          const field = fieldOf(groupIndex, ticketIndex);
          if (holder.documentHash) {
            if (seen.has(holder.documentHash)) throw duplicateHolder(field);
            seen.add(holder.documentHash);
          }
          return { holder, field, useProfile: ticket.useProfile === true };
        });
        plan.set(group.departureId.toLowerCase(), resolved);
      });
      return plan;
    },

    /**
     * Ya apartadas las plazas: cada salida apartada tiene que tener un titular por plaza (400
     * HOLDERS_MISMATCH) y, si su experiencia lo pide, todos con documento (409 PROFILE_INCOMPLETE para
     * "Soy yo"; 400 HOLDER_DOCUMENT_REQUIRED para los escritos a mano). Devuelve departureId → titulares.
     */
    match(plan, lines) {
      const mismatches = [];
      for (const line of lines) {
        const resolved = plan.get(String(line.departureId).toLowerCase());
        if (!resolved || resolved.length !== line.seats) {
          mismatches.push({ field: "holders", message: `departure ${line.departureId} has ${line.seats} seat(s) and needs one holder each` });
        }
      }
      const reserved = new Set(lines.map((line) => String(line.departureId).toLowerCase()));
      for (const departureId of plan.keys()) {
        if (!reserved.has(departureId)) mismatches.push({ field: "holders", message: `departure ${departureId} is not in the cart` });
      }
      if (mismatches.length > 0) {
        const error = withCode(createError("The holders do not match the seats in the cart", 400), "HOLDERS_MISMATCH");
        error.details = mismatches;
        throw error;
      }

      for (const line of lines) {
        if (line.requiresDocument === false) continue;
        for (const { holder, field, useProfile } of plan.get(String(line.departureId).toLowerCase())) {
          if (holder.documentHash) continue;
          if (useProfile) {
            const error = withCode(createError("The profile is missing data required to buy tickets", 409), "PROFILE_INCOMPLETE");
            error.details = [{ field: "profile.document", message: "profile.document is required" }];
            throw error;
          }
          const error = withCode(createError("This experience requires an identity document for every holder", 400), "HOLDER_DOCUMENT_REQUIRED");
          error.details = [{ field: `${field}.documentNumber`, message: `${field}.documentNumber is required` }];
          throw error;
        }
      }
      return new Map([...plan].map(([departureId, resolved]) => [departureId, resolved]));
    },

    /** Un titular solo (cambiar el titular de una entrada): "Soy yo" o a mano */
    async resolveOne(user, input, { requestId, requiresDocument }) {
      const holder = input.useProfile ? await fromProfile(user, { requestId }) : fromInput(input, user.email);
      if (requiresDocument && !holder.documentHash) {
        const error = input.useProfile
          ? withCode(createError("The profile is missing data required to buy tickets", 409), "PROFILE_INCOMPLETE")
          : withCode(createError("This experience requires an identity document for every holder", 400), "HOLDER_DOCUMENT_REQUIRED");
        error.details = [input.useProfile ? { field: "profile.document", message: "profile.document is required" } : { field: "documentNumber", message: "documentNumber is required" }];
        throw error;
      }
      return holder;
    },
  };
}

