import { z } from "zod";
import { holdersSchema } from "./holder.schema.js";

// Los body son estrictos: un campo que no está aquí es un 400 ("total is not allowed")
const objectId = z.string().regex(/^[0-9a-f]{24}$/i);

// Crear el pedido desde el carrito: el total que vio el comprador, en euros, y el titular de cada
// plaza (schemas/holder.schema.js). Las líneas salen del carrito (en la API) y los importes los
// calcula la API: el número de titulares de cada salida tiene que ser el de sus plazas.
export const checkoutSchema = z.strictObject({
  expectedTotal: z.number().min(0).multipleOf(0.01),
  holders: holdersSchema,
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

// Las ventas del panel (fase 9). Las fechas, días (AAAA-MM-DD) en hora de Madrid; to incluye ese día
const day = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "must be a date (YYYY-MM-DD)");
const salesFilters = {
  state: z.enum(["pending", "paid", "expired", "cancelled", "refunded"]).optional(),
  // El código del pedido, o el nombre o el correo del comprador
  q: z.string().trim().max(100).optional(),
  from: day.optional(),
  to: day.optional(),
};
const fromBeforeTo = (value) => !value.from || !value.to || value.from <= value.to;
const fromBeforeToIssue = { message: "from must be before to", path: ["from"] };

export const salesQuerySchema = z
  .object({
    ...salesFilters,
    page: z.coerce.number().int().min(1).default(1),
    limit: z.coerce.number().int().min(1).max(100).default(20),
  })
  .refine(fromBeforeTo, fromBeforeToIssue);

export const salesExportQuerySchema = z.object(salesFilters).refine(fromBeforeTo, fromBeforeToIssue);

export const salesStatsQuerySchema = z
  .object({ from: salesFilters.from, to: salesFilters.to })
  .refine(fromBeforeTo, fromBeforeToIssue);
