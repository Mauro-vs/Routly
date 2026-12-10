// Pagar un pedido con Stripe, el webhook y lo del admin (reembolsos y reconciliación). Responde
// { data }, como los pedidos. Fábrica sin try/catch: Express 5 manda los errores al errorHandler
export function createPaymentController({ paymentService, isTest = false }) {
  return {
    // { clientSecret, amountCents, currency, expiresAt }: lo que necesita el formulario de Stripe
    async createIntent(req, res) {
      res.json({ data: await paymentService.createIntent(req.user, req.params.id, { requestId: req.id }) });
    },

    // 200 con el pedido pagado, o 202 si Stripe aún lo está procesando
    async confirm(req, res) {
      const { status, order } = await paymentService.confirm(req.user, req.params.id, { requestId: req.id });
      res.status(status).json({ data: order });
    },

    // El aviso de Stripe: comprobar la firma, tratarlo y contestar. Un error es un 500 (o un 400 si
    // la firma no vale) y Stripe lo reintenta solo
    async webhook(req, res) {
      const event = paymentService.verifyWebhook(req.body, req.get("stripe-signature"));
      const result = await paymentService.handleWebhookEvent(event, { requestId: req.id });
      if (!isTest) console.info(`[${req.id}] Stripe webhook ${event.type} ${event.id}: ${result}`);
      res.json({ received: true });
    },

    async refund(req, res) {
      res.json({ data: await paymentService.refund(req.params.id, req.body, { requestId: req.id }) });
    },

    async reconcile(req, res) {
      res.json({ data: await paymentService.reconcile({ requestId: req.id }) });
    },
  };
}
