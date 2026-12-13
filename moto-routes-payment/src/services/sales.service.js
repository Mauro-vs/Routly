import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { orderRepository } from "../repositories/order.repository.js";
import { paymentRepository } from "../repositories/payment.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { notFound, withCode } from "../utils/errors.js";
import { presentHolder, presentOrder } from "./order.presenter.js";

/*
 * Las ventas del panel (fase 9, solo el admin): el listado con filtros, el detalle con su línea de
 * tiempo, las cifras y el CSV. Solo lee: reembolsar es payment.service.js refund.
 *
 * Los días de los filtros (AAAA-MM-DD) son de Madrid: from desde las 00:00 de ese día y to hasta el
 * final del suyo. El listado y el CSV filtran por createdAt (cuándo se hizo el pedido); las cifras,
 * por paidAt (cuándo se cobró).
 */
export const SALES_TIMEZONE = "Europe/Madrid";
// Más filas no caben en una hoja que se abra bien: el CSV se corta ahí y lo dice la cabecera X-Truncated
export const SALES_EXPORT_LIMIT = 5000;

const orderNotFound = () => withCode(notFound("Order"), "ORDER_NOT_FOUND");

// Lo que la zona horaria va por delante de UTC en ese instante, en ms
function zoneOffset(date, timeZone) {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat("en-US", { timeZone, hourCycle: "h23", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", minute: "2-digit", second: "2-digit" })
      .formatToParts(date)
      .map((part) => [part.type, part.value])
  );
  return Date.UTC(parts.year, parts.month - 1, parts.day, parts.hour, parts.minute, parts.second) - date.getTime();
}

/** Las 00:00 de ese día (AAAA-MM-DD) en Madrid, como Date */
export function startOfDay(day, timeZone = SALES_TIMEZONE) {
  const [year, month, date] = day.split("-").map(Number);
  const guess = Date.UTC(year, month - 1, date);
  const first = guess - zoneOffset(new Date(guess), timeZone);
  // Si el cambio de hora cae entre medias, el segundo cálculo lo corrige
  return new Date(guess - zoneOffset(new Date(first), timeZone));
}

/** { $gte, $lt } para un campo de fecha, o null sin from ni to */
export function dayRange({ from, to } = {}) {
  if (!from && !to) return null;
  const range = {};
  if (from) range.$gte = startOfDay(from);
  if (to) {
    const next = new Date(`${to}T00:00:00Z`);
    next.setUTCDate(next.getUTCDate() + 1);
    range.$lt = startOfDay(next.toISOString().slice(0, 10));
  }
  return range;
}

const escapeRegex = (text) => text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

/** El filtro de MongoDB del listado y el CSV: estado, texto (código, nombre o correo) y fechas */
export function salesFilter({ state, q, from, to } = {}) {
  const filter = {};
  if (state) filter.state = state;
  if (q) {
    const pattern = new RegExp(escapeRegex(q), "i");
    filter.$or = [{ code: pattern }, { "buyer.name": pattern }, { "buyer.email": pattern }];
  }
  const createdAt = dayRange({ from, to });
  if (createdAt) filter.createdAt = createdAt;
  return filter;
}

/**
 * Lo que ha pasado con un pedido, de lo más antiguo a lo más reciente. Sale de lo que ya se guarda
 * (fechas del pedido, el pago, sus reembolsos y las entradas): no hay una colección de eventos.
 *   created, payment_failed, paid, expired, cancelled, refund, check_in, no_show
 */
export function buildTimeline(order, { payment = null, tickets = [] } = {}) {
  const events = [{ type: "created", at: order.createdAt, amountCents: order.totalCents }];
  if (payment?.lastError && payment.state === "failed") events.push({ type: "payment_failed", at: payment.updatedAt, detail: payment.lastError });
  if (order.paidAt) events.push({ type: "paid", at: order.paidAt, amountCents: payment?.amountCents ?? order.totalCents });
  if (order.expiredAt) events.push({ type: "expired", at: order.expiredAt });
  if (order.cancelledAt) events.push({ type: "cancelled", at: order.cancelledAt });
  if (payment?.refundId && !payment.refunds?.some((refund) => refund.refundId === payment.refundId)) {
    // El reembolso automático de un pago que llegó sin plazas
    events.push({ type: "refund", at: payment.updatedAt, amountCents: payment.amountCents, reason: "Pago tardío sin plazas", ticketCodes: [], automatic: true });
  }
  const codeOf = new Map(tickets.map((ticket) => [String(ticket._id), ticket.code]));
  for (const refund of payment?.refunds ?? []) {
    events.push({
      type: "refund",
      at: refund.createdAt,
      amountCents: refund.amountCents,
      reason: refund.reason ?? null,
      ticketCodes: refund.ticketIds.map((id) => codeOf.get(String(id))).filter(Boolean),
    });
  }
  for (const ticket of tickets) {
    const holder = ticket.holder?.fullName ?? null;
    if (ticket.checkedInAt) events.push({ type: "check_in", at: ticket.checkedInAt, ticketCode: ticket.code, holder, method: ticket.checkInMethod ?? null });
    if (ticket.noShowAt) events.push({ type: "no_show", at: ticket.noShowAt, ticketCode: ticket.code, holder });
  }
  return events.filter((event) => event.at).sort((a, b) => new Date(a.at) - new Date(b.at));
}

// Una celda del CSV: entre comillas si hace falta, y sin fórmulas (una celda que empieza por = + - @
// la ejecutaría la hoja de cálculo)
function cell(value) {
  let text = value === null || value === undefined ? "" : String(value);
  if (/^[=+\-@\t\r]/.test(text)) text = `'${text}`;
  return /[";\n\r]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
}

// Euros con coma decimal: el CSV va con ; para que el Excel en español lo abra en columnas
const euros = (cents) => (cents / 100).toFixed(2).replace(".", ",");
const madridTime = (date) =>
  date ? new Intl.DateTimeFormat("sv-SE", { timeZone: SALES_TIMEZONE, dateStyle: "short", timeStyle: "short" }).format(new Date(date)) : "";

export const SALES_CSV_HEADER = ["Pedido", "Creado", "Pagado", "Estado", "Pago", "Comprador", "Correo", "Experiencias", "Plazas", "Total (€)", "Reembolsado (€)", "Neto (€)"];

export function salesCsv(orders, { items = [], payments = [] } = {}) {
  const rows = orders.map((order) => {
    const lines = items.filter((item) => String(item.orderId) === String(order._id));
    const payment = payments.find((one) => String(one.orderId) === String(order._id));
    const refunded = order.refundedCents ?? 0;
    return [
      order.code,
      madridTime(order.createdAt),
      madridTime(order.paidAt),
      order.state,
      payment?.state ?? "",
      order.buyer.name,
      order.buyer.email,
      [...new Set(lines.map((line) => line.experienceTitle))].join(" | "),
      order.totalItems,
      euros(order.totalCents),
      euros(refunded),
      euros(["paid", "refunded"].includes(order.state) ? order.totalCents - refunded : 0),
    ];
  });
  // BOM: sin él, Excel lee el UTF-8 como si fuera Latin-1 (Ã³ en vez de ó)
  return "\uFEFF" + [SALES_CSV_HEADER, ...rows].map((row) => row.map(cell).join(";")).join("\r\n") + "\r\n";
}

export function createSalesService() {
  async function withListDetails(orders) {
    const ids = orders.map((order) => order._id);
    const [items, payments] = await Promise.all([orderItemRepository.findByOrders(ids), paymentRepository.findByOrders(ids)]);
    return { items, payments };
  }

  return {
    /** El listado: con líneas y pago (sin entradas), paginado */
    async list(query) {
      const filter = salesFilter(query);
      const { page, limit } = query;
      const [orders, total] = await Promise.all([orderRepository.findForSales(filter, { skip: (page - 1) * limit, limit }), orderRepository.countForSales(filter)]);
      const { items, payments } = await withListDetails(orders);
      const data = orders.map((order) =>
        presentOrder(order, {
          items: items.filter((item) => String(item.orderId) === String(order._id)),
          payment: payments.find((payment) => String(payment.orderId) === String(order._id)) ?? null,
        })
      );
      return { data, total };
    },

    /** Un pedido con todo, cuándo entró cada titular y su línea de tiempo */
    async detail(id) {
      const order = await orderRepository.findById(id);
      if (!order) throw orderNotFound();
      const [items, payment, tickets] = await Promise.all([
        orderItemRepository.findByOrder(order._id),
        paymentRepository.findByOrder(order._id),
        ticketRepository.findByOrder(order._id),
      ]);
      const presented = presentOrder(order, { items, payment, tickets });
      const extra = new Map(tickets.map((ticket) => [String(ticket._id), ticket]));
      return {
        ...presented,
        userId: order.userId,
        tickets: presented.tickets.map((ticket) => {
          const raw = extra.get(String(ticket._id));
          return { ...ticket, holder: presentHolder(raw.holder), checkedInAt: raw.checkedInAt ?? null, checkInMethod: raw.checkInMethod ?? null, noShowAt: raw.noShowAt ?? null };
        }),
        timeline: buildTimeline(order, { payment, tickets }),
      };
    },

    /**
     * Las cifras de lo cobrado en el rango (por paidAt): pedidos, bruto, reembolsado, neto, entradas,
     * ticket medio y por día; y cuántos pedidos hay en cada estado (por createdAt)
     */
    async stats({ from, to } = {}) {
      const range = dayRange({ from, to });
      const [figures, byState] = await Promise.all([orderRepository.salesFigures(range, { timezone: SALES_TIMEZONE }), orderRepository.countByState(range)]);
      const totals = figures.totals[0] ?? { orders: 0, grossCents: 0, refundedCents: 0, tickets: 0, refundedOrders: 0 };
      return {
        from: from ?? null,
        to: to ?? null,
        orders: totals.orders,
        tickets: totals.tickets,
        grossCents: totals.grossCents,
        refundedCents: totals.refundedCents,
        netCents: totals.grossCents - totals.refundedCents,
        averageCents: totals.orders ? Math.round(totals.grossCents / totals.orders) : 0,
        refundedOrders: totals.refundedOrders,
        byState: Object.fromEntries(["pending", "paid", "expired", "cancelled", "refunded"].map((state) => [state, byState[state] ?? 0])),
        byDay: figures.byDay.map((day) => ({ date: day._id, orders: day.orders, grossCents: day.grossCents, refundedCents: day.refundedCents, netCents: day.grossCents - day.refundedCents })),
      };
    },

    /** El CSV del listado con los mismos filtros, hasta SALES_EXPORT_LIMIT filas. { csv, total, truncated } */
    async exportCsv(query) {
      const filter = salesFilter(query);
      const [orders, total] = await Promise.all([orderRepository.findForSales(filter, { limit: SALES_EXPORT_LIMIT }), orderRepository.countForSales(filter)]);
      return { csv: salesCsv(orders, await withListDetails(orders)), total, truncated: total > orders.length };
    },
  };
}
