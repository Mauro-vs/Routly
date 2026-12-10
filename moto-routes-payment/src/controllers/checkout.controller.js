// El checkout. Fábrica, como los demás controladores: recibe su service. Sin try/catch: Express 5
// manda los errores de un async al errorHandler
export function createCheckoutController({ checkoutService }) {
  return {
    async checkout(req, res) {
      const { order, replayed } = await checkoutService.checkout(req.user, req.body, { key: req.idempotencyKey, requestId: req.id });
      // La misma respuesta que la primera vez, con la marca de que es una repetición
      if (replayed) res.set("Idempotent-Replayed", "true");
      res.status(201).json({ data: order });
    },
  };
}
