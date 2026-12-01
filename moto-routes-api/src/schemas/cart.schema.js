import { z } from "zod";
import { CART_LIMITS } from "../models/cart.model.js";
import { objectIdSchema } from "./common.schema.js";

// Plazas de una salida: entero de 1 al tope del carrito
const quantity = z.number().int().min(1).max(CART_LIMITS.quantityMax);

// z.strictObject: el precio y los totales los pone la API; si llegan en el body, 400
export const addItemSchema = z.strictObject({
  departureId: objectIdSchema,
  quantity: quantity.default(1),
});

export const updateItemSchema = z.strictObject({
  quantity,
});

export const itemParamSchema = z.object({
  itemId: objectIdSchema,
});
