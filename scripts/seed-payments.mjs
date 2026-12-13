// node scripts/seed-payments.mjs [--uri mongodb://...] (lo lanza npm run seed después del de la API)
//
// Los datos de ejemplo del servicio de pagos, coherentes con las plazas que deja el seed de la API
// (seat_reservations): borra las colecciones de pagos y crea
//
//   1. Por cada seat_reservation held o confirmed (las del seed de la API): su pedido (pending o
//      paid, con el mismo orderId), sus líneas, su pago y una entrada por plaza. La primera de cada
//      salida, a nombre del comprador; las demás, acompañantes de ejemplo
//   2. Un reembolso parcial de una entrada en el primer pedido pagado: la entrada pasa a refunded, el
//      pago a partially_refunded y la API suelta esa plaza (seatsBooked - 1, la reserva
//      partially_released), como lo deja un reembolso de verdad
//   3. Tres pedidos ya cerrados en otras salidas, con su seat_reservation released (no ocupan plaza):
//      uno reembolsado entero, uno caducado sin pagar y uno cancelado por el comprador
//
// Así el panel (Ventas) y la web (Mis compras, Mis entradas, el guía) tienen de todo, y
// check:integrity de la API no encuentra nada: las plazas que ocupan las reservas son las de
// seatsBooked. Como scripts/migrate-payments.mjs, es la única pieza (con ella) que escribe en
// colecciones de los dos servicios: un script de desarrollo, fuera de los dos.
//
// Nunca lee ningún .env: la URI es --uri, o MONGODB_URI, o la de desarrollo de siempre.
import { createHash, randomInt } from "node:crypto";
import { createRequire } from "node:module";
import path from "node:path";
import { ROOT, dim, fail, ok, title } from "./lib.mjs";

const args = process.argv.slice(2);
const uriIndex = args.indexOf("--uri");
const uri = uriIndex !== -1 ? args[uriIndex + 1] : process.env.MONGODB_URI ?? "mongodb://localhost:27017/moto_routes?replicaSet=rs0";

const require = createRequire(path.join(ROOT, "moto-routes-payment", "package.json"));
const { MongoClient, ObjectId } = require("mongoose").mongo;

// Las colecciones del servicio de pagos (moto-routes-payment/src/models), que se vacían
const PAYMENT_COLLECTIONS = ["orders", "order_items", "payments", "tickets", "checkout_requests", "stripe_events", "holder_locks", "access_logs"];

const CROCKFORD = "0123456789ABCDEFGHJKMNPQRSTVWXYZ";
const madrid = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/Madrid", year: "2-digit", month: "2-digit", day: "2-digit" });
function buildCode(type, date) {
  const parts = Object.fromEntries(madrid.formatToParts(date).map((part) => [part.type, part.value]));
  const random = Array.from({ length: 5 }, () => CROCKFORD[randomInt(CROCKFORD.length)]).join("");
  return `RTL-${type}-${parts.year}${parts.month}${parts.day}-${random}`;
}
// Un id de Stripe de mentira, estable por pedido: el seed no cobra
const fakeStripeId = (prefix, seed) => `${prefix}_seed_${createHash("sha256").update(String(seed)).digest("hex").slice(0, 24)}`;
const minutesAgo = (minutes, from = new Date()) => new Date(from.getTime() - minutes * 60 * 1000);

// Los acompañantes de ejemplo: del documento, solo el tipo y los 4 últimos (como lo guarda pagos)
const COMPANIONS = [
  ["Jorge Gil", "dni", "678Z"],
  ["Elena Castro", "nie", "567L"],
  ["Hugo Vidal", "passport", "4421"],
  ["Sara Blanco", "dni", "112K"],
  ["Iván Medina", "dni", "905B"],
  ["Lucía Pardo", "nie", "330M"],
];
const companion = (index) => {
  const [fullName, documentType, documentLast4] = COMPANIONS[index % COMPANIONS.length];
  const email = `${fullName.toLowerCase().normalize("NFD").replace(/[^a-z ]/g, "").replace(" ", ".")}@ejemplo.es`;
  return { fullName, email, documentType, documentLast4, documentHash: null, isBuyer: false, documentErasedAt: null };
};

const client = new MongoClient(uri, { serverSelectionTimeoutMS: 5000 });
const summary = { orders: 0, items: 0, payments: 0, tickets: 0, reservations: 0 };

try {
  await client.connect();
  const db = client.db();
  const c = (name) => db.collection(name);
  title("Datos de ejemplo de pagos");
  console.log(dim(`  ${uri.replace(/\/\/[^@]*@/, "//***@")}`));

  // La foto principal de una experiencia, como la copia el pedido al comprar
  const coverOf = async (experienceId) => {
    const image = await c("images").findOne(
      { ownerType: "experience", ownerId: experienceId, isActive: true, deletedAt: null },
      { sort: { isCover: -1, position: 1 }, projection: { _id: 0, url: 1, alt: 1 } },
    );
    return image ?? null;
  };

  for (const name of PAYMENT_COLLECTIONS) await c(name).deleteMany({});
  // Lo que dejó un seed de pagos anterior, para poder repetirlo: las reservas released de los pedidos
  // cerrados se borran, y el reembolso parcial de ejemplo se deshace (la plaza vuelve a estar vendida)
  await c("seat_reservations").deleteMany({ seededByPayments: true });
  for (const reservation of await c("seat_reservations").find({ "releases.releaseId": /^re_seed_/ }).toArray()) {
    for (const release of reservation.releases.filter((one) => one.releaseId.startsWith("re_seed_"))) {
      for (const line of release.lines) {
        await c("departures").updateOne({ _id: line.departureId }, { $inc: { seatsBooked: line.seats } });
        const index = reservation.lines.findIndex((one) => String(one.departureId) === String(line.departureId));
        reservation.lines[index].releasedSeats -= line.seats;
      }
    }
    const releases = reservation.releases.filter((one) => !one.releaseId.startsWith("re_seed_"));
    await c("seat_reservations").updateOne(
      { _id: reservation._id },
      { $set: { lines: reservation.lines, releases, state: releases.length ? "partially_released" : "confirmed" } }
    );
  }

  const usersById = new Map((await c("users").find({}, { projection: { name: 1, email: 1, roleId: 1 } }).toArray()).map((user) => [String(user._id), user]));
  const buyerOf = (userId) => {
    const user = usersById.get(String(userId));
    return { name: user?.name ?? "Comprador", email: user?.email ?? "comprador@routly.dev" };
  };

  /** El pedido, sus líneas, su pago y sus entradas a partir de las líneas de una reserva */
  async function createOrder({ orderId, userId, lines, state, createdAt, holdMinutes = 15 }) {
    const buyer = buyerOf(userId);
    const totalCents = lines.reduce((sum, line) => sum + line.subtotalCents, 0);
    const totalItems = lines.reduce((sum, line) => sum + line.seats, 0);
    const paid = state === "paid" || state === "refunded";
    const paidAt = paid ? new Date(createdAt.getTime() + 4 * 60 * 1000) : null;
    const expiresAt = new Date(createdAt.getTime() + holdMinutes * 60 * 1000);
    const order = {
      _id: orderId,
      code: buildCode("ORD", createdAt),
      userId,
      buyer,
      state,
      stockState: { pending: "held", paid: "confirmed", refunded: "released", expired: "released", cancelled: "released" }[state],
      stockReleaseReason: { refunded: "refund", expired: "expired", cancelled: "cancelled" }[state] ?? null,
      totalCents,
      totalItems,
      currency: "EUR",
      expiresAt,
      paidAt,
      expiredAt: state === "expired" ? expiresAt : null,
      cancelledAt: state === "cancelled" ? new Date(createdAt.getTime() + 6 * 60 * 1000) : null,
      refundedCents: 0,
      lockVersion: 0,
      createdAt,
      updatedAt: createdAt,
    };
    const items = await Promise.all(lines.map(async (line) => ({
      _id: new ObjectId(),
      orderId,
      departureId: line.departureId,
      experienceId: line.experienceId,
      hostUserId: line.hostUserId,
      seats: line.seats,
      unitPriceCents: line.unitPriceCents,
      subtotalCents: line.subtotalCents,
      experienceTitle: line.experienceTitle,
      experienceSlug: line.experienceSlug,
      coverImage: line.coverImage ?? (await coverOf(line.experienceId)),
      meetingPoint: line.meetingPoint ?? null,
      departureSku: line.departureSku,
      startAt: line.startAt,
      endAt: line.endAt,
      requiresDocument: line.requiresDocument ?? true,
      createdAt,
      updatedAt: createdAt,
    })));
    const paymentState = { pending: "processing", paid: "paid", refunded: "paid", expired: "cancelled", cancelled: "cancelled" }[state];
    const payment = {
      _id: new ObjectId(),
      orderId,
      userId,
      provider: "stripe",
      state: paymentState,
      amountCents: totalCents,
      currency: "EUR",
      stripePaymentIntentId: fakeStripeId("pi", orderId),
      stripeStatus: paid ? "succeeded" : state === "pending" ? "processing" : "canceled",
      ...(state === "expired" && { lastError: "Your card was declined." }),
      refunds: [],
      paidAt,
      createdAt,
      updatedAt: paidAt ?? createdAt,
    };
    const ticketState = { pending: "pending_payment", paid: "valid", refunded: "valid", expired: "expired", cancelled: "cancelled" }[state];
    let companionIndex = 0;
    const tickets = items.flatMap((item) =>
      Array.from({ length: item.seats }, (_, index) => ({
        _id: new ObjectId(),
        code: buildCode("TKT", createdAt),
        orderId,
        orderItemId: item._id,
        userId,
        departureId: item.departureId,
        experienceId: item.experienceId,
        hostUserId: item.hostUserId,
        startAt: item.startAt,
        endAt: item.endAt,
        holder:
          index === 0
            ? { fullName: buyer.name, email: buyer.email, documentType: "dni", documentLast4: "123X", documentHash: null, isBuyer: true, documentErasedAt: null }
            : companion(companionIndex++),
        state: ticketState,
        priceCents: item.unitPriceCents,
        qrVersion: 1,
        checkedInAt: null,
        checkedInBy: null,
        checkInMethod: null,
        noShowAt: null,
        createdAt,
        updatedAt: createdAt,
      }))
    );

    await c("order_items").insertMany(items);
    await c("payments").insertOne(payment);
    await c("tickets").insertMany(tickets);
    await c("orders").insertOne(order);
    summary.orders++;
    summary.items += items.length;
    summary.payments++;
    summary.tickets += tickets.length;
    return { order, items, payment, tickets };
  }

  /** Un reembolso como el de payment.service.js refund: Stripe (de mentira), entradas, pago y pedido */
  async function refundTickets({ order, tickets, reason, at, left }) {
    const amountCents = tickets.reduce((sum, ticket) => sum + ticket.priceCents, 0);
    const byDeparture = new Map();
    for (const ticket of tickets) byDeparture.set(String(ticket.departureId), { departureId: ticket.departureId, seats: (byDeparture.get(String(ticket.departureId))?.seats ?? 0) + 1 });
    const refund = {
      refundId: fakeStripeId("re", `${order._id}-${tickets.map((ticket) => ticket._id).join(",")}`),
      amountCents,
      ticketIds: tickets.map((ticket) => ticket._id),
      reason,
      lines: [...byDeparture.values()],
      stockReleased: true,
      createdAt: at,
    };
    await c("tickets").updateMany({ _id: { $in: refund.ticketIds } }, { $set: { state: "refunded", updatedAt: at } });
    await c("payments").updateOne({ orderId: order._id }, { $push: { refunds: refund }, $set: { state: left ? "partially_refunded" : "refunded", updatedAt: at } });
    await c("orders").updateOne({ _id: order._id }, { $inc: { refundedCents: amountCents }, $set: { updatedAt: at, ...(!left && { state: "refunded" }) } });
    return refund;
  }

  // 1. Las reservas del seed de la API → sus pedidos
  const reservations = await c("seat_reservations").find({ state: { $in: ["held", "confirmed"] } }).sort({ createdAt: 1 }).toArray();
  const now = new Date();
  let firstPaid = null;
  for (const [index, reservation] of reservations.entries()) {
    const state = reservation.state === "confirmed" ? "paid" : "pending";
    const createdAt = state === "paid" ? minutesAgo(60 * 24 * (3 + index)) : minutesAgo(5);
    const created = await createOrder({ orderId: reservation.orderId, userId: reservation.userId, lines: reservation.lines, state, createdAt });
    if (state === "pending") await c("seat_reservations").updateOne({ _id: reservation._id }, { $set: { expiresAt: created.order.expiresAt } });
    firstPaid ??= state === "paid" ? { reservation, ...created } : null;
  }

  // 2. Una entrada devuelta en el primer pedido pagado (y su plaza, de vuelta en la API)
  if (firstPaid && firstPaid.tickets.length > 1) {
    const ticket = firstPaid.tickets.at(-1);
    const at = minutesAgo(60 * 24);
    const refund = await refundTickets({ order: firstPaid.order, tickets: [ticket], reason: "No puede venir: baja de un acompañante", at, left: true });
    const lineIndex = firstPaid.reservation.lines.findIndex((line) => String(line.departureId) === String(ticket.departureId));
    await c("seat_reservations").updateOne(
      { _id: firstPaid.reservation._id },
      {
        $set: { state: "partially_released", updatedAt: at },
        $inc: { [`lines.${lineIndex}.releasedSeats`]: 1 },
        $push: { releases: { releaseId: refund.refundId, reason: "refund", lines: refund.lines, at } },
      }
    );
    await c("departures").updateOne({ _id: ticket.departureId }, { $inc: { seatsBooked: -1 } });
  }

  // 3. Pedidos cerrados en otras salidas futuras: su reserva ya soltó las plazas (released)
  const used = new Set(reservations.flatMap((reservation) => reservation.lines.map((line) => String(line.departureId))));
  const departures = await c("departures")
    .find({ state: "scheduled", startAt: { $gt: now }, deletedAt: null, _id: { $nin: [...used].map((id) => new ObjectId(id)) } })
    .sort({ startAt: 1 })
    .limit(3)
    .toArray();
  const closed = [
    { state: "refunded", seats: 2, days: 6, reason: "Se cancela por el temporal" },
    { state: "expired", seats: 1, days: 2 },
    { state: "cancelled", seats: 3, days: 1 },
  ];
  for (const [index, departure] of departures.entries()) {
    const plan = closed[index];
    const experience = await c("experiences").findOne({ _id: departure.experienceId });
    const host = experience && (await c("hosts").findOne({ _id: experience.hostId }));
    if (!experience || !host) continue;
    // Quien compra: cualquiera que no sea el anfitrión de esa salida ni el admin
    const buyer = [...usersById.values()].find((user) => String(user._id) !== String(host.userId) && !/admin/.test(user.email));
    if (!buyer) continue;
    const unitPriceCents = Math.round(departure.price * 100);
    const line = {
      departureId: departure._id,
      experienceId: experience._id,
      hostUserId: host.userId,
      seats: plan.seats,
      unitPriceCents,
      subtotalCents: unitPriceCents * plan.seats,
      experienceTitle: experience.title,
      experienceSlug: experience.slug,
      coverImage: await coverOf(experience._id),
      meetingPoint: experience.meetingPoint ?? null,
      departureSku: departure.sku,
      startAt: departure.startAt,
      endAt: departure.endAt,
      requiresDocument: true,
      releasedSeats: plan.state === "refunded" ? plan.seats : 0,
    };
    const createdAt = minutesAgo(60 * 24 * plan.days);
    const orderId = new ObjectId();
    const created = await createOrder({ orderId, userId: buyer._id, lines: [line], state: plan.state === "refunded" ? "paid" : plan.state, createdAt });
    let releases = [];
    let releasedAt = created.order.expiredAt ?? created.order.cancelledAt;
    if (plan.state === "refunded") {
      releasedAt = minutesAgo(60 * 24 * (plan.days - 1));
      const refund = await refundTickets({ order: created.order, tickets: created.tickets, reason: plan.reason, at: releasedAt, left: false });
      await c("orders").updateOne({ _id: orderId }, { $set: { stockState: "released", stockReleaseReason: "refund" } });
      releases = [{ releaseId: refund.refundId, reason: "refund", lines: refund.lines, at: releasedAt }];
    }
    await c("seat_reservations").insertOne({
      orderId,
      userId: buyer._id,
      state: "released",
      lines: [line],
      totalCents: line.subtotalCents,
      totalItems: line.seats,
      expiresAt: created.order.expiresAt,
      confirmedAt: created.order.paidAt,
      releasedAt,
      releaseReason: plan.state === "refunded" ? "refund" : plan.state,
      releases,
      lockVersion: 0,
      // Para que el siguiente seed de pagos sepa cuáles son suyas
      seededByPayments: true,
      createdAt,
      updatedAt: releasedAt,
    });
    summary.reservations++;
  }

  for (const name of ["orders", "order_items", "payments", "tickets"]) console.log(`  ${name}: ${await c(name).countDocuments()}`);
  ok(
    `Pagos de ejemplo: ${summary.orders} pedido(s), ${summary.items} línea(s), ${summary.payments} pago(s), ${summary.tickets} entrada(s) ` +
      `y ${summary.reservations} seat_reservation(s) released`
  );
} catch (error) {
  fail(`El seed de pagos ha fallado: ${error.message}`);
  process.exitCode = 1;
} finally {
  await client.close();
}
