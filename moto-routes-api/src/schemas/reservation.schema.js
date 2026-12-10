import { z } from "zod";
import { CART_LIMITS } from "../models/cart.model.js";
import { RELEASE_REASONS } from "../models/seatReservation.model.js";
import { objectIdSchema } from "./common.schema.js";

/*
 * Lo que manda el servicio de pagos a /internal/reservations (contracts/internal-reservations.json).
 * Estrictos: un campo que no esté aquí es un 400, así un cambio en pagos que la API no conoce falla
 * en los tests de contrato y no en producción.
 */

// Apartar las plazas del carrito del usuario para un pedido de pagos
export const createReservationSchema = z.strictObject({
  // Lo genera pagos y lo guarda con su Idempotency-Key antes de llamar: repetirlo da la misma reserva
  orderId: objectIdSchema,
  userId: objectIdSchema,
  // El total que vio el comprador, en euros (como en el carrito): si ya no es ese, CART_TOTAL_CHANGED
  expectedTotal: z.number().min(0).multipleOf(0.01),
  // Hasta cuándo las aparta pagos (su ORDER_HOLD_MINUTES). ISO 8601 con zona
  expiresAt: z.iso.datetime({ offset: true }),
});

export const reservationOrderParamSchema = z.object({
  orderId: objectIdSchema,
});

// Confirmar las plazas de un pedido ya cobrado. late: el pago llegó cuando el pedido ya había caducado
export const confirmReservationSchema = z.strictObject({
  late: z.boolean().optional(),
});

// Soltar plazas. Sin lines, todas; con lines (un reembolso de entradas sueltas), solo esas, y entonces
// releaseId es obligatorio: repetir el mismo release no suelta las plazas dos veces
export const releaseReservationSchema = z
  .strictObject({
    reason: z.enum(RELEASE_REASONS),
    releaseId: z.string().trim().min(1).max(100).optional(),
    lines: z
      .array(z.strictObject({ departureId: objectIdSchema, seats: z.number().int().min(1).max(CART_LIMITS.quantityMax) }))
      .min(1)
      .max(CART_LIMITS.itemsMax)
      .optional(),
  })
  .refine((body) => !body.lines || body.releaseId, { message: "releaseId is required with lines", path: ["releaseId"] });
