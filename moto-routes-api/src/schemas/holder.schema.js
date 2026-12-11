import { z } from "zod";
import { objectIdSchema } from "./common.schema.js";

// GET /internal/users/:userId/holder?requireDocument=false
export const holderParamSchema = z.strictObject({ userId: objectIdSchema });

// Por defecto, con documento: pagos dice false solo si ninguna experiencia del pedido lo pide
export const holderQuerySchema = z.strictObject({
  requireDocument: z.enum(["true", "false"]).default("true").transform((value) => value === "true"),
});
