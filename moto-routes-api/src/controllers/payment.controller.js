import { paymentService } from "../services/payment.service.js";

// Pagar un pedido con Stripe. Responde { data }, como los pedidos. Sin try/catch: Express 5 manda
// los errores de un async al errorHandler.
export const paymentController = {
  // { clientSecret, amountCents, currency, expiresAt }: lo que necesita el formulario de Stripe
  async createIntent(req, res) {
    res.json({ data: await paymentService.createIntent(req.user, req.params.orderId) });
  },

  // 200 con el pedido pagado, o 202 si Stripe aún lo está procesando
  async confirm(req, res) {
    const { status, order } = await paymentService.confirm(req.user, req.params.orderId);
    res.status(status).json({ data: order });
  },
};
