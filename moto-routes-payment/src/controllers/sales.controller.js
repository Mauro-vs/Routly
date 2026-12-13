// Las ventas del panel (solo el admin): listado, detalle, cifras y CSV. Responde { data }, salvo el CSV
export function createSalesController({ salesService }) {
  return {
    async list(req, res) {
      const { page, limit } = req.query;
      const { data, total } = await salesService.list(req.query);
      res.set({ "X-Total-Count": String(total), "X-Page": String(page), "X-Limit": String(limit) });
      res.json({ data });
    },

    async detail(req, res) {
      res.json({ data: await salesService.detail(req.params.id) });
    },

    async stats(req, res) {
      res.json({ data: await salesService.stats(req.query) });
    },

    // Se descarga como ventas-AAAA-MM-DD.csv. X-Truncated: true si había más filas que las que caben
    async exportCsv(req, res) {
      const { csv, total, truncated } = await salesService.exportCsv(req.query);
      const today = new Date().toISOString().slice(0, 10);
      res.set({
        "Content-Type": "text/csv; charset=utf-8",
        "Content-Disposition": `attachment; filename="ventas-${today}.csv"`,
        "X-Total-Count": String(total),
        "X-Truncated": String(truncated),
      });
      res.send(csv);
    },
  };
}
