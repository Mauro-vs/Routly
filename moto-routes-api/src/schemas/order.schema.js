import { z } from "zod";
import { BOOKING_STATES } from "../models/booking.model.js";
import { defineListQuery, equals } from "../utils/listQuery.js";
import { objectIdSchema } from "./common.schema.js";

// Crear un pedido: solo el total que vio el rider. Las líneas salen de su carrito y los importes
// los calcula la API; si el total ya no es ese, 409 CART_TOTAL_CHANGED
export const createOrderSchema = z.strictObject({
  expectedTotal: z.number().min(0).multipleOf(0.01),
});

export const orderIdParamSchema = z.object({
  id: objectIdSchema,
});

// Query params de GET /api/bookings (utils/listQuery.js), el listado del panel. Sin ?q= (las
// reservas no tienen índice de texto) ni ?status= (no se activan ni desactivan)
const bookingList = defineListQuery({
  sort: ["createdAt", "seats", "totalPrice"],
  filters: {
    departureId: { schema: objectIdSchema, to: equals("departureId") },
    experienceId: { schema: objectIdSchema, to: equals("experienceId") },
    userId: { schema: objectIdSchema, to: equals("userId") },
    orderId: { schema: objectIdSchema, to: equals("orderId") },
    state: { schema: z.enum(BOOKING_STATES), to: equals("state") },
  },
});

export const bookingListQuery = { ...bookingList, schema: bookingList.schema.omit({ q: true, status: true }) };
