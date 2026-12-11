import { z } from "zod";
import { holdersSchema } from "./holder.schema.js";

// Los body son estrictos: un campo que no está aquí es un 400 ("total is not allowed")
const objectId = z.string().regex(/^[0-9a-f]{24}$/i);

// Crear el pedido desde el carrito: el total que vio el comprador, en euros, y el titular de cada
// plaza (schemas/holder.schema.js). Las líneas salen del carrito (en la API) y los importes los
// calcula la API: el número de titulares de cada salida tiene que ser el de sus plazas.
// TRANSICIÓN hasta la fase 8 (la web aún no pide titulares): sin holders, la primera entrada de cada
// salida es del comprador (sin documento) y las demás quedan sin titular, como en la fase 3
export const checkoutSchema = z.strictObject({
  expectedTotal: z.number().min(0).multipleOf(0.01),
  holders: holdersSchema.optional(),
});

export const orderIdParamSchema = z.object({ id: objectId });

// El admin devuelve un pedido pagado: unas entradas (sin ticketIds, todas las que siguen válidas) y
// por qué. Body estricto
export const refundSchema = z.strictObject({
  ticketIds: z.array(objectId).min(1).max(100).optional(),
  reason: z.string().trim().min(3).max(200),
});

// Mis compras, paginado como los listados de la API
export const mineQuerySchema = z.object({
  page: z.coerce.number().int().min(1).default(1),
  limit: z.coerce.number().int().min(1).max(50).default(10),
});
