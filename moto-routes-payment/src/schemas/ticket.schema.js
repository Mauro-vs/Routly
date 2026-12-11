import { z } from "zod";
import { CODE_PATTERN } from "../utils/codes.js";
import { holderInputSchema } from "./holder.schema.js";

const objectId = z.string().regex(/^[0-9a-f]{24}$/i);

export const ticketIdParamSchema = z.object({ id: objectId });
export const checkInTicketParamSchema = z.object({ ticketId: objectId });
export const departureParamSchema = z.object({ departureId: objectId });

// Mis entradas: las próximas (por defecto) o las pasadas, paginado
export const myTicketsQuerySchema = z.object({
  when: z.enum(["upcoming", "past"]).default("upcoming"),
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(20),
});

// Cambiar el titular: el mismo que en el checkout
export const changeHolderSchema = holderInputSchema;

// El check-in: el QR escaneado (token) o el código tecleado (ticketCode), uno de los dos
export const checkInSchema = z
  .strictObject({
    token: z.string().trim().min(20).max(2000).optional(),
    ticketCode: z.string().trim().toUpperCase().regex(CODE_PATTERN).optional(),
  })
  .refine((value) => (value.token === undefined) !== (value.ticketCode === undefined), {
    message: "Send either token or ticketCode",
    path: ["token"],
  });
