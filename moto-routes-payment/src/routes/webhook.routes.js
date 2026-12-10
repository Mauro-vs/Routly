import express, { Router } from "express";

// Los avisos de Stripe (POST /payments/webhook). Sin sesión: quien llama es Stripe, y lo que prueba
// que es él es la firma (Stripe-Signature). La firma se calcula sobre el body exacto que envía, así
// que aquí se lee en bruto (un Buffer) con express.raw, y app.js monta este router ANTES de
// express.json: si el JSON se parseara y se volviera a serializar, la firma ya no cuadraría
export function webhookRouter({ controller }) {
  const router = Router();
  router.post("/", express.raw({ type: "application/json", limit: "100kb" }), controller.webhook);
  return router;
}
