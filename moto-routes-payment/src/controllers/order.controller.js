// Los pedidos de quien tiene la sesión, y el barrido para el admin
export function createOrderController({ orderService }) {
  return {
    async mine(req, res) {
      const { page, limit } = req.query;
      const { data, total } = await orderService.mine(req.user, { page, limit });
      res.set({ "X-Total-Count": String(total), "X-Page": String(page), "X-Limit": String(limit) });
      res.json({ data });
    },

    async find(req, res) {
      res.json({ data: await orderService.find(req.user, req.params.id) });
    },

    async cancel(req, res) {
      res.json({ data: await orderService.cancel(req.user, req.params.id, { requestId: req.id }) });
    },

    // El barrido de caducados, ahora (el mismo que lanza server.js cada minuto)
    async expire(req, res) {
      res.json({ data: await orderService.sweep() });
    },
  };
}
