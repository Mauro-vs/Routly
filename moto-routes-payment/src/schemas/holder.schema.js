import { z } from "zod";
import { DOCUMENT_TYPES } from "../models/ticket.model.js";
import { checkDocument } from "../utils/identity.js";

/*
 * El titular de una entrada, como llega en el checkout y al cambiarlo:
 *   { useProfile: true }                                          "Soy yo": los datos del perfil (la API)
 *   { fullName, email, documentType?, documentNumber? }           escrito a mano
 *
 * El documento se valida igual que el del perfil en la API (utils/identity.js: letra de control del
 * DNI y el NIE) y se normaliza. Aquí todavía va en claro: el service saca sus 4 últimos y su huella
 * y lo descarta. Si una experiencia lo pide (requiresDocument), es obligatorio; eso se sabe al apartar.
 * Sale normalizado: { useProfile: true } o { fullName, email, document: { type, number } | null }.
 */
const fullName = z
  .string()
  .trim()
  .min(2)
  .max(120)
  .regex(/^\p{L}[\p{L}\p{M}' .-]*$/u);

export const holderInputSchema = z
  .strictObject({
    useProfile: z.literal(true).optional(),
    fullName: fullName.optional(),
    email: z.string().trim().toLowerCase().max(254).email().optional(),
    documentType: z.enum(DOCUMENT_TYPES).optional(),
    documentNumber: z.string().max(30).optional(),
  })
  .transform((value, ctx) => {
    if (value.useProfile) {
      const extra = ["fullName", "email", "documentType", "documentNumber"].filter((field) => value[field] !== undefined);
      for (const field of extra) ctx.addIssue({ code: "custom", path: [field], message: `${field} is not allowed with useProfile` });
      return extra.length ? z.NEVER : { useProfile: true };
    }
    let ok = true;
    for (const field of ["fullName", "email"]) {
      if (value[field] === undefined) {
        ctx.addIssue({ code: "custom", path: [field], message: `${field} is required` });
        ok = false;
      }
    }
    if ((value.documentType === undefined) !== (value.documentNumber === undefined)) {
      const missing = value.documentType === undefined ? "documentType" : "documentNumber";
      ctx.addIssue({ code: "custom", path: [missing], message: "documentType and documentNumber go together" });
      return z.NEVER;
    }
    let document = null;
    if (value.documentType !== undefined) {
      const result = checkDocument(value.documentType, value.documentNumber);
      if (!result.valid) {
        ctx.addIssue({ code: "custom", path: ["documentNumber"], message: `documentNumber ${result.reason}`, params: { code: "INVALID_DOCUMENT" } });
        return z.NEVER;
      }
      document = { type: value.documentType, number: result.number };
    }
    return ok ? { fullName: value.fullName, email: value.email, document } : z.NEVER;
  });

// Las entradas de cada salida del carrito, en el checkout: una por plaza
export const holdersSchema = z
  .array(
    z.strictObject({
      departureId: z.string().regex(/^[0-9a-f]{24}$/i),
      tickets: z.array(holderInputSchema).min(1).max(20),
    })
  )
  .min(1)
  .max(20)
  .superRefine((groups, ctx) => {
    const seen = new Set();
    groups.forEach((group, index) => {
      const id = group.departureId.toLowerCase();
      if (seen.has(id)) ctx.addIssue({ code: "custom", path: [index, "departureId"], message: "departureId is repeated" });
      seen.add(id);
      // "Soy yo" una vez por salida (en dos salidas distintas, sí: va a las dos)
      if (group.tickets.filter((ticket) => ticket.useProfile).length > 1) {
        ctx.addIssue({ code: "custom", path: [index, "tickets"], message: "useProfile can be used only once per departure" });
      }
    });
  });
