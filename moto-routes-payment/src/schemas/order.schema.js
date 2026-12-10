import { z } from "zod";

// Los body son estrictos: un campo que no está aquí es un 400 ("total is not allowed")
const objectId = z.string().regex(/^[0-9a-f]{24}$/i);

// Crear el pedido desde el carrito: solo el total que vio el comprador, en euros. Las líneas salen del
// carrito (en la API) y los importes los calcula la API. Los titulares (holders) llegan en la fase 6
export const checkoutSchema = z.strictObject({
  expectedTotal: z.number().min(0).multipleOf(0.01),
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
