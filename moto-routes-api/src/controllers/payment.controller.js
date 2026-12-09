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

  // El aviso de Stripe: comprobar la firma, tratarlo y contestar enseguida. Un error es un 500 (o un
  // 400 si la firma no vale) y Stripe lo reintenta solo
  async webhook(req, res) {
    const event = paymentService.verifyWebhook(req.body, req.get("stripe-signature"));
    const result = await paymentService.handleWebhookEvent(event);
    if (process.env.NODE_ENV !== "test") console.info(`Stripe webhook ${event.type} ${event.id}: ${result}`);
    res.json({ received: true });
  },
};
