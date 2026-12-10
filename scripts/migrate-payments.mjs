// npm run migrate:payments [-- --dry-run] [-- --uri mongodb://...]
//
// Pasa los pedidos que hizo la API (antes de moto-routes-payment) al formato del servicio de pagos,
// una sola vez (docs/adr/0001-servicio-de-pagos.md). Es idempotente: lo ya migrado se salta, así que
// se puede repetir sin miedo. Con --dry-run solo cuenta y enseña lo que haría, sin escribir nada.
//
//   1. Pedidos de la API (sin stockState):
//      - pending o paid → su seat_reservation (held o confirmed) con las líneas de order_items. No
//        toca seatsHeld ni seatsBooked de las salidas: ya cuentan esas plazas
//      - todos → stockState (held, confirmed o released), buyer (del usuario) y, en sus order_items,
//        hostUserId, unitPriceCents, subtotalCents y requiresDocument; en su pago, refunds: []
//   2. Cada booking → tantas entradas (tickets) como plazas, con el estado que le toca. La primera,
//      a nombre del comprador (sin documento); las demás, "Por asignar" (acompañante N)
//   3. bookings → bookings_legacy (no se borra hasta que se decida)
//
// Al terminar, check:integrity de la API no debería tener hallazgos nuevos.
//
// Es la única pieza que lee y escribe colecciones de los dos servicios: una migración de una vez,
// fuera de los dos (scripts/ de la raíz), como el seed.
import { randomInt } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { ROOT, bold, dim, fail, green, ok, title } from "./lib.mjs";

const args = process.argv.slice(2);
const dryRun = args.includes("--dry-run");
const uriIndex = args.indexOf("--uri");
// Nunca lee ningún .env: la URI por defecto es la de desarrollo, o --uri / MONGODB_URI
const uri = uriIndex !== -1 ? args[uriIndex + 1] : process.env.MONGODB_URI ?? "mongodb://localhost:27017/moto_routes?replicaSet=rs0";

const require = createRequire(path.join(ROOT, "moto-routes-payment", "package.json"));
const { MongoClient, ObjectId } = require("mongoose").mongo;

// ---------- Códigos y estados ----------

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const madrid = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", year: "2-digit", month: "2-digit", day: "2-digit" });
function buildCode(type, date) {
  const parts = Object.fromEntries(madrid.formatToParts(date).map((part) => [part.type, part.value]));
  const random = Array.from({ length: 5 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join("");
  return `RTL-${type}-${parts.year}${parts.month}${parts.day}-${random}`;
}
const toCents = (euros) => Math.round(euros * 100);

// El pedido de la API → stockState y el estado de su seat_reservation
const STOCK = {
  pending: { stockState: "held", reservation: "held" },
  paid: { stockState: "confirmed", reservation: "confirmed" },
  expired: { stockState: "released", reservation: null },
  cancelled: { stockState: "released", reservation: null },
};
// El estado de una booking → el de sus entradas
const TICKET_STATE = {
  pending_payment: "pending_payment",
  confirmed: "valid",
  completed: "checked_in",
  expired: "expired",
  cancelled: "cancelled",
};

// ---------- La migración ----------

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
const summary = { orders: 0, reservations: 0, items: 0, payments: 0, tickets: 0, bookingsRenamed: false, skipped: 0 };
const plan = [];

try {
  await client.connect();
  const db = client.db();
  const c = (name) => db.collection(name);
  const collections = new Set((await db.listCollections({}, { nameOnly: true }).toArray()).map((collection) => collection.name));
  const bookingsName = collections.has("bookings") ? "bookings" : collections.has("bookings_legacy") ? "bookings_legacy" : null;

  title(`Migración de pagos ${dryRun ? "(--dry-run: no se escribe nada)" : ""}`);
  console.log(dim(`  ${uri.replace(/\/\/[^@]*@/, "//***@")}`));

  const hostUserOf = new Map();
  async function hostUserId(experienceId) {
    const key = String(experienceId);
    if (!hostUserOf.has(key)) {
      const experience = await c("experiences").findOne({ _id: experienceId }, { projection: { hostId: 1 } });
      const host = experience && (await c("hosts").findOne({ _id: experience.hostId }, { projection: { userId: 1 } }));
      hostUserOf.set(key, host?.userId ?? null);
    }
    return hostUserOf.get(key);
  }

  for (const order of await c("orders").find({ stockState: { $exists: false } }).sort({ createdAt: 1 }).toArray()) {
    const rule = STOCK[order.state];
    if (!rule) {
      plan.push(`  ? pedido ${order.code}: estado ${order.state} desconocido, se salta`);
      summary.skipped++;
      continue;
    }
    const user = await c("users").findOne({ _id: order.userId }, { projection: { name: 1, email: 1 } });
    const items = await c("order_items").find({ orderId: order._id }).sort({ startAt: 1, _id: 1 }).toArray();
    const lines = [];
    for (const item of items) {
      const host = item.hostUserId ?? (await hostUserId(item.experienceId));
      if (!host) throw new Error(`Order ${order.code}: no host for experience ${item.experienceId}`);
      const unitPriceCents = item.unitPriceCents ?? toCents(item.unitPrice);
      lines.push({
        item,
        set: { hostUserId: host, unitPriceCents, subtotalCents: item.subtotalCents ?? unitPriceCents * item.seats, requiresDocument: item.requiresDocument ?? true, coverImage: item.coverImage ?? null },
      });
    }
    const bookings = bookingsName ? await c(bookingsName).find({ orderId: order._id }).toArray() : [];
    const ticketCount = bookings.reduce((sum, booking) => sum + booking.seats, 0);

    plan.push(
      `  ${bold(order.code)} ${order.state} → stockState ${rule.stockState}` +
        `${rule.reservation ? `, seat_reservation ${rule.reservation}` : ""}, ${items.length} línea(s), ${ticketCount} entrada(s)`
    );
    summary.orders++;
    summary.items += items.length;
    summary.payments++;
    if (rule.reservation) summary.reservations++;
    summary.tickets += ticketCount;
    if (dryRun) continue;

    const session = client.startSession();
    try {
      await session.withTransaction(async () => {
        const now = new Date();
        // Puede que una pasada anterior ya creara la reserva (idempotente por orderId)
        if (rule.reservation && !(await c("seat_reservations").findOne({ orderId: order._id }, { session }))) {
          await c("seat_reservations").insertOne(
            {
              orderId: order._id,
              userId: order.userId,
              state: rule.reservation,
              lines: lines.map(({ item, set }) => ({
                departureId: item.departureId,
                experienceId: item.experienceId,
                hostUserId: set.hostUserId,
                seats: item.seats,
                unitPriceCents: set.unitPriceCents,
                subtotalCents: set.subtotalCents,
                experienceTitle: item.experienceTitle,
                experienceSlug: item.experienceSlug,
                coverImage: set.coverImage,
                departureSku: item.departureSku,
                startAt: item.startAt,
                endAt: item.endAt,
                requiresDocument: set.requiresDocument,
                releasedSeats: 0,
              })),
              totalCents: order.totalCents,
              totalItems: order.totalItems,
              expiresAt: order.expiresAt,
              confirmedAt: rule.reservation === "confirmed" ? order.paidAt ?? now : null,
              releasedAt: null,
              releaseReason: null,
              releases: [],
              lockVersion: 0,
              createdAt: order.createdAt ?? now,
              updatedAt: now,
            },
            { session }
          );
        }
        for (const { item, set } of lines) await c("order_items").updateOne({ _id: item._id }, { $set: set }, { session });
        await c("payments").updateOne({ orderId: order._id, refunds: { $exists: false } }, { $set: { refunds: [] } }, { session });

        for (const booking of bookings) {
          const item = items.find((candidate) => String(candidate.departureId) === String(booking.departureId));
          if (!item) throw new Error(`Booking ${booking.code}: no order_item for its departure`);
          if (await c("tickets").findOne({ orderId: order._id, departureId: booking.departureId }, { session })) continue;
          const state = TICKET_STATE[booking.state] ?? "cancelled";
          await c("tickets").insertMany(
            Array.from({ length: booking.seats }, (_, index) => ({
              code: buildCode("TKT", booking.createdAt ?? now),
              orderId: order._id,
              orderItemId: item._id,
              userId: order.userId,
              departureId: booking.departureId,
              experienceId: booking.experienceId,
              hostUserId: lines.find((line) => line.item._id === item._id).set.hostUserId,
              startAt: item.startAt,
              endAt: item.endAt,
              holder:
                index === 0
                  ? { fullName: user?.name ?? "Comprador", email: user?.email ?? "", documentType: null, documentLast4: null, documentHash: null, isBuyer: true }
                  : { fullName: `${user?.name ?? "Comprador"} (acompañante ${index})`, email: user?.email ?? "", documentType: null, documentLast4: null, documentHash: null, isBuyer: false },
              state,
              priceCents: lines.find((line) => line.item._id === item._id).set.unitPriceCents,
              qrVersion: 1,
              checkedInAt: null,
              checkedInBy: null,
              checkInMethod: null,
              createdAt: booking.createdAt ?? now,
              updatedAt: now,
            })),
            { session }
          );
        }

        // Lo último: con stockState, el pedido ya es del servicio de pagos
        await c("orders").updateOne(
          { _id: order._id, stockState: { $exists: false } },
          {
            $set: {
              stockState: rule.stockState,
              stockReleaseReason: rule.reservation ? null : order.state,
              buyer: { name: user?.name ?? "Comprador", email: user?.email ?? "" },
              refundedCents: 0,
            },
          },
          { session }
        );
      });
    } finally {
      await session.endSession();
    }
  }

  if (collections.has("bookings") && !collections.has("bookings_legacy")) {
    plan.push(`  bookings → ${bold("bookings_legacy")} (${await c("bookings").countDocuments()} documento(s))`);
    summary.bookingsRenamed = true;
    if (!dryRun) await c("bookings").rename("bookings_legacy");
  }

  console.log(plan.length ? plan.join("\n") : "  Nada que migrar: ya está hecho");
  console.log(
    `\n  ${summary.orders} pedido(s), ${summary.reservations} seat_reservation(s), ${summary.items} línea(s), ` +
      `${summary.payments} pago(s), ${summary.tickets} entrada(s)${summary.bookingsRenamed ? ", bookings renombrada" : ""}` +
      `${summary.skipped ? `, ${summary.skipped} saltado(s)` : ""}`
  );
  if (dryRun) console.log(dim("\n  --dry-run: no se ha escrito nada. Sin --dry-run, lo hace de verdad"));
  else ok(green("Migración hecha. Comprueba con: npm run check:integrity --prefix moto-routes-api"));
} catch (error) {
  fail(`La migración ha fallado: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
