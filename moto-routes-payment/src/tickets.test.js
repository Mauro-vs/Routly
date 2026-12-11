import assert from "node:assert/strict";
import { randomUUID } from "node:crypto";
import { after, before, describe, it } from "node:test";
import { decodeProtectedHeader, generateKeyPair, jwtVerify, createLocalJWKSet, SignJWT } from "jose";
import mongoose from "mongoose";
import { AccessLog } from "./models/accessLog.model.js";
import { CheckoutRequest } from "./models/checkoutRequest.model.js";
import { HolderLock } from "./models/holderLock.model.js";
import { Order } from "./models/order.model.js";
import { Ticket } from "./models/ticket.model.js";
import { createCheckoutService } from "./services/checkout.service.js";
import { QR_AUDIENCE, QR_ISSUER, sweepTickets } from "./services/ticket.service.js";
import { startDbApp } from "./testing/db.js";
import { CONTRACT_LINES, CONTRACT_TOTAL_CENTS } from "./testing/fakeStockClient.js";
import { holdersFor, manualHolder, newDni } from "./testing/holders.js";

/*
 * Fase 6: entradas nominales (titulares en el checkout), el QR firmado, lo del guía (salidas,
 * asistentes, check-in y deshacerlo) y los barridos (no_show y borrado RGPD del documento).
 */
const HOUR = 60 * 60 * 1000;
const TOTAL = CONTRACT_TOTAL_CENTS / 100;
let t;
let admin;
before(async () => {
  t = await startDbApp("tickets");
  admin = await t.user({ role: "admin", name: "Admin" });
});
after(() => t?.stop());

const post = (user, body, key = randomUUID()) => user.post("/payments/checkout", body, { "idempotency-key": key });
const reservesOf = (orderId) => t.stock.calls.filter((call) => call.op === "reserve" && call.orderId === String(orderId));
const releasesOf = (orderId) => t.stock.calls.filter((call) => call.op === "release" && call.orderId === String(orderId));

/** Una salida propia: de ese anfitrión, que empieza dentro de startsIn y dura 4 h */
function lineFor(host, { startsIn = HOUR, seats = 2, requiresDocument = true } = {}) {
  const startAt = new Date(Date.now() + startsIn);
  return {
    ...structuredClone(CONTRACT_LINES[0]),
    departureId: String(new mongoose.Types.ObjectId()),
    hostUserId: host.id,
    seats,
    subtotalCents: 8900 * seats,
    startAt: startAt.toISOString(),
    endAt: new Date(startAt.getTime() + 4 * HOUR).toISOString(),
    requiresDocument,
  };
}

/** Compra esas líneas con esos titulares y deja sus entradas valid (como pagadas) */
async function buy(buyer, lines, holders = holdersFor(lines), { paid = true } = {}) {
  t.stock.fillCart(buyer.id, { lines });
  const total = lines.reduce((sum, line) => sum + line.subtotalCents, 0) / 100;
  const response = await post(buyer, { expectedTotal: total, holders });
  assert.equal(response.status, 201, JSON.stringify(response.body));
  const order = response.body.data;
  if (paid) await Ticket.updateMany({ orderId: order._id }, { state: "valid" });
  return order;
}

const ticketsOf = (orderId) => Ticket.find({ orderId }).select("+holder.documentHash").sort({ code: 1 }).lean();

describe("titulares en el checkout", () => {
  it("Soy yo: los datos del perfil (la API), con el tipo y los 4 últimos del documento", async () => {
    const rider = await t.user({ name: "Marta Ruiz" });
    t.stock.setProfile(rider.id, { name: rider.name, email: rider.email, firstName: "Marta", lastName: "Ruiz Gómez", document: { type: "dni", number: "12345678Z" } });
    const holders = [
      { departureId: CONTRACT_LINES[0].departureId, tickets: [{ useProfile: true }, manualHolder()] },
      { departureId: CONTRACT_LINES[1].departureId, tickets: [{ useProfile: true }] },
    ];
    t.stock.fillCart(rider.id);
    const response = await post(rider, { expectedTotal: TOTAL, holders });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const mine = response.body.data.tickets.filter((ticket) => ticket.holder.isBuyer);
    assert.equal(mine.length, 2);
    for (const ticket of mine) {
      assert.deepEqual(ticket.holder, { fullName: "Marta Ruiz Gómez", email: rider.email, isBuyer: true, documentType: "dni", documentLast4: "678Z" });
    }
    // Se pidió a la API sin exigir documento (se sabe al apartar si hace falta)
    const call = t.stock.calls.findLast((c) => c.op === "holder");
    assert.equal(call.body.requireDocument, false);
  });

  it("el número no se guarda en ningún sitio: solo los 4 últimos y la huella HMAC", async () => {
    const rider = await t.user();
    const number = newDni();
    const holders = holdersFor(CONTRACT_LINES, (line, index) => (line.seats === 2 && index === 0 ? manualHolder({ documentNumber: number }) : manualHolder()));
    const order = await buy(rider, CONTRACT_LINES, holders, { paid: false });
    const raw = JSON.stringify(await Promise.all([ticketsOf(order._id), CheckoutRequest.find({}).lean(), HolderLock.find({}).lean()]));
    assert.ok(!raw.includes(number), "el número aparece en la base de datos");
    const [first] = (await ticketsOf(order._id)).filter((ticket) => ticket.holder.documentLast4 === number.slice(-4));
    assert.match(first.holder.documentHash, /^[0-9a-f]{64}$/);
  });

  it("perfil sin nombre legal: 409 PROFILE_INCOMPLETE antes de apartar; sin documento en una salida que lo pide, 409 y se sueltan las plazas", async () => {
    const rider = await t.user();
    t.stock.setProfile(rider.id, { name: rider.name, email: rider.email });
    t.stock.fillCart(rider.id);
    const holders = holdersFor(CONTRACT_LINES, (line, index) => (index === 0 ? { useProfile: true } : manualHolder()));
    const empty = await post(rider, { expectedTotal: TOTAL, holders });
    assert.deepEqual([empty.status, empty.body.code], [409, "PROFILE_INCOMPLETE"]);
    assert.deepEqual(empty.body.details.map((detail) => detail.field), ["profile.firstName", "profile.lastName"]);
    assert.equal(t.stock.calls.filter((call) => call.op === "reserve" && call.body.userId === rider.id).length, 0);

    t.stock.setProfile(rider.id, { name: rider.name, email: rider.email, firstName: "Marta", lastName: "Ruiz" });
    const noDocument = await post(rider, { expectedTotal: TOTAL, holders });
    assert.deepEqual([noDocument.status, noDocument.body.code], [409, "PROFILE_INCOMPLETE"]);
    assert.deepEqual(noDocument.body.details, [{ field: "profile.document", message: "profile.document is required" }]);
    const reserve = t.stock.calls.findLast((call) => call.op === "reserve" && call.body.userId === rider.id);
    assert.equal(releasesOf(reserve.orderId)[0].body.reason, "compensation");
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);
  });

  it("a mano: sin documento donde se pide, 400 HOLDER_DOCUMENT_REQUIRED; donde no se pide, vale", async () => {
    const rider = await t.user();
    const host = await t.user({ role: "host" });
    const lines = [lineFor(host, { startsIn: 72 * HOUR, seats: 1 })];
    const withoutDocument = [{ departureId: lines[0].departureId, tickets: [{ fullName: "Pep Sense Dni", email: "pep@example.com" }] }];
    t.stock.fillCart(rider.id, { lines });
    const required = await post(rider, { expectedTotal: 89, holders: withoutDocument });
    assert.deepEqual([required.status, required.body.code], [400, "HOLDER_DOCUMENT_REQUIRED"]);

    const optional = [{ ...lines[0], departureId: String(new mongoose.Types.ObjectId()), requiresDocument: false }];
    const order = await buy(rider, optional, [{ departureId: optional[0].departureId, tickets: withoutDocument[0].tickets }], { paid: false });
    assert.deepEqual([order.tickets[0].holder.documentType, order.tickets[0].holder.documentLast4], [null, null]);
  });

  it("DNI con la letra mal: 400 INVALID_DOCUMENT sin llamar a la API; campos de más o a medias, 400", async () => {
    const rider = await t.user();
    const before = t.stock.calls.length;
    const bad = holdersFor(CONTRACT_LINES, () => manualHolder({ documentNumber: "12345678A" }));
    const response = await post(rider, { expectedTotal: TOTAL, holders: bad });
    assert.deepEqual([response.status, response.body.code], [400, "INVALID_DOCUMENT"]);
    assert.equal(response.body.details[0].field, "holders.0.tickets.0.documentNumber");

    const halfDocument = holdersFor(CONTRACT_LINES, () => ({ fullName: "Ana", email: "ana@example.com", documentType: "dni" }));
    assert.equal((await post(rider, { expectedTotal: TOTAL, holders: halfDocument })).status, 400);
    const mixed = holdersFor(CONTRACT_LINES, () => ({ useProfile: true, fullName: "Ana" }));
    assert.equal((await post(rider, { expectedTotal: TOTAL, holders: mixed })).status, 400);
    const twice = [{ departureId: CONTRACT_LINES[0].departureId, tickets: [{ useProfile: true }, { useProfile: true }] }];
    assert.equal((await post(rider, { expectedTotal: TOTAL, holders: twice })).status, 400);
    assert.equal(t.stock.calls.length, before);
  });

  it("titulares que no cuadran con las plazas: 400 HOLDERS_MISMATCH y se sueltan", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const short = [{ departureId: CONTRACT_LINES[0].departureId, tickets: [manualHolder()] }, { departureId: CONTRACT_LINES[1].departureId, tickets: [manualHolder()] }];
    const response = await post(rider, { expectedTotal: TOTAL, holders: short });
    assert.deepEqual([response.status, response.body.code], [400, "HOLDERS_MISMATCH"]);
    const reserve = t.stock.calls.findLast((call) => call.op === "reserve" && call.body.userId === rider.id);
    assert.equal(releasesOf(reserve.orderId).length, 1);
    assert.equal(await Order.countDocuments({ userId: rider.id }), 0);
  });

  it("el mismo documento dos veces en una salida: 409 DUPLICATE_HOLDER, en el pedido y contra otro pedido; en otra salida, sí", async () => {
    const rider = await t.user();
    const number = newDni();
    const same = [{ departureId: CONTRACT_LINES[0].departureId, tickets: [manualHolder({ documentNumber: number }), manualHolder({ documentNumber: number })] }, { departureId: CONTRACT_LINES[1].departureId, tickets: [manualHolder()] }];
    t.stock.fillCart(rider.id);
    const inside = await post(rider, { expectedTotal: TOTAL, holders: same });
    assert.deepEqual([inside.status, inside.body.code], [409, "DUPLICATE_HOLDER"]);
    assert.equal(inside.body.details[0].field, "holders.0.tickets.1");

    // En dos salidas distintas, el mismo documento vale
    const host = await t.user({ role: "host" });
    const lines = [lineFor(host, { startsIn: 72 * HOUR, seats: 1 }), lineFor(host, { startsIn: 96 * HOUR, seats: 1 })];
    const first = await buy(rider, lines, lines.map((line) => ({ departureId: line.departureId, tickets: [manualHolder({ documentNumber: number })] })));

    // Otro pedido con ese documento en la primera: 409, y sus plazas vuelven
    const other = await t.user();
    t.stock.fillCart(other.id, { lines: [lines[0]] });
    const again = await post(other, { expectedTotal: 89, holders: [{ departureId: lines[0].departureId, tickets: [manualHolder({ documentNumber: number })] }] });
    assert.deepEqual([again.status, again.body.code], [409, "DUPLICATE_HOLDER"]);
    const reserve = t.stock.calls.findLast((call) => call.op === "reserve" && call.body.userId === other.id);
    assert.equal(releasesOf(reserve.orderId)[0].body.reason, "compensation");

    // Si la primera entrada deja de ocupar plaza (devuelta), el documento queda libre
    await Ticket.updateMany({ orderId: first._id, departureId: lines[0].departureId }, { state: "refunded" });
    t.stock.fillCart(other.id, { lines: [lines[0]] });
    const free = await post(other, { expectedTotal: 89, holders: [{ departureId: lines[0].departureId, tickets: [manualHolder({ documentNumber: number })] }] });
    assert.equal(free.status, 201, JSON.stringify(free.body));
  });

  it("dos compras a la vez con el mismo documento en la misma salida: solo una", async () => {
    const host = await t.user({ role: "host" });
    const line = lineFor(host, { startsIn: 72 * HOUR, seats: 1 });
    const number = newDni();
    const buyers = await Promise.all([t.user(), t.user(), t.user()]);
    for (const buyer of buyers) t.stock.fillCart(buyer.id, { lines: [line] });
    const responses = await Promise.all(
      buyers.map((buyer) => post(buyer, { expectedTotal: 89, holders: [{ departureId: line.departureId, tickets: [manualHolder({ documentNumber: number })] }] }))
    );
    assert.deepEqual(responses.map((r) => r.status).sort(), [201, 409, 409], JSON.stringify(responses.map((r) => r.body.code)));
    assert.equal(await Ticket.countDocuments({ departureId: line.departureId }), 1);
  });

  it("idempotencia: la misma clave y los mismos titulares, el mismo pedido; con otro documento, 422", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const key = randomUUID();
    const holders = holdersFor();
    const first = await post(rider, { expectedTotal: TOTAL, holders }, key);
    assert.equal(first.status, 201);
    const again = await post(rider, { expectedTotal: TOTAL, holders }, key);
    assert.deepEqual([again.status, again.body.data._id], [201, first.body.data._id]);
    const changed = structuredClone(holders);
    changed[0].tickets[0].documentNumber = newDni();
    const other = await post(rider, { expectedTotal: TOTAL, holders: changed }, key);
    assert.deepEqual([other.status, other.body.code], [422, "IDEMPOTENCY_KEY_REUSED"]);
  });

  it("transición hasta la fase 8: sin holders (lo que manda hoy la web), el comprador en la primera plaza de cada salida", async () => {
    const rider = await t.user();
    t.stock.fillCart(rider.id);
    const response = await post(rider, { expectedTotal: TOTAL });
    assert.equal(response.status, 201, JSON.stringify(response.body));
    const holders = response.body.data.tickets.map((ticket) => ticket.holder?.isBuyer ?? null);
    assert.deepEqual(holders.sort(), [null, true, true]);
  });

  it("sin DOCUMENT_HASH_PEPPER: 503 PII_UNAVAILABLE sin apartar nada", async () => {
    const service = createCheckoutService({ stockClient: t.stock, config: { orders: { holdMinutes: 15 }, holders: { pepper: null } } });
    const before = t.stock.calls.length;
    await assert.rejects(
      service.checkout({ id: String(new mongoose.Types.ObjectId()), email: "x@routly.dev" }, { expectedTotal: TOTAL, holders: holdersFor() }, { key: randomUUID() }),
      (error) => error.status === 503 && error.code === "PII_UNAVAILABLE"
    );
    assert.equal(t.stock.calls.length, before);
  });
});

describe("el QR y mis entradas", () => {
  it("una entrada valid trae su QR: EdDSA con kid, iss, aud, { tid, did, v } y caduca 24 h después de la salida; siempre el mismo", async () => {
    const rider = await t.user();
    const order = await buy(rider, CONTRACT_LINES);
    const [ticket] = order.tickets;
    const read = await rider.get(`/payments/tickets/${ticket._id}`);
    assert.equal(read.status, 200, JSON.stringify(read.body));
    const { qrToken } = read.body.data;
    assert.equal(decodeProtectedHeader(qrToken).kid, t.app.ticketKeys.kid);
    const { payload, protectedHeader } = await jwtVerify(qrToken, createLocalJWKSet(t.app.ticketKeys.jwks), { issuer: QR_ISSUER, audience: QR_AUDIENCE });
    assert.equal(protectedHeader.alg, "EdDSA");
    assert.deepEqual([payload.tid, payload.did, payload.v], [ticket._id, ticket.departureId, 1]);
    assert.equal(payload.exp, Math.floor(new Date(ticket.endAt).getTime() / 1000) + 24 * 3600);
    assert.deepEqual(Object.keys(payload).sort(), ["aud", "did", "exp", "iat", "iss", "tid", "v"]);
    assert.equal((await rider.get(`/payments/tickets/${ticket._id}`)).body.data.qrToken, qrToken);
    assert.equal(read.body.data.experience.title, "Pirineo en moto");
  });

  it("sin pagar no hay QR; quién la ve: el comprador, su titular (por su correo) y el admin; otro, 404", async () => {
    const rider = await t.user();
    const friend = await t.user({ name: "Amiga" });
    const holders = holdersFor(CONTRACT_LINES, (line, index) => manualHolder(index === 1 ? { email: friend.email } : {}));
    const order = await buy(rider, CONTRACT_LINES, holders, { paid: false });
    const friendTicket = order.tickets.find((ticket) => ticket.holder.email === friend.email);
    assert.equal((await rider.get(`/payments/tickets/${friendTicket._id}`)).body.data.qrToken, null);

    await Ticket.updateMany({ orderId: order._id }, { state: "valid" });
    const asFriend = await friend.get(`/payments/tickets/${friendTicket._id}`);
    assert.equal(asFriend.status, 200);
    assert.ok(asFriend.body.data.qrToken);
    const stranger = await t.user();
    assert.equal((await stranger.get(`/payments/tickets/${friendTicket._id}`)).status, 404);
    assert.equal((await admin.get(`/payments/tickets/${friendTicket._id}`)).status, 200);
    assert.equal(await AccessLog.countDocuments({ action: "ticket", ticketId: friendTicket._id }), 1);

    // Mis entradas: el comprador ve las 3; la amiga, la suya
    const mine = await rider.get("/payments/tickets/mine");
    assert.deepEqual([mine.status, mine.body.data.length, mine.headers.get("x-total-count")], [200, 3, "3"]);
    const hers = await friend.get("/payments/tickets/mine");
    assert.deepEqual(hers.body.data.map((ticket) => ticket._id), [friendTicket._id]);
    assert.equal((await rider.get("/payments/tickets/mine?when=past")).body.data.length, 0);
  });

  it("cambiar el titular: solo el comprador, sube qrVersion y el QR anterior deja de valer; hasta 24 h antes", async () => {
    const rider = await t.user();
    const host = await t.user({ role: "host" });
    const far = lineFor(host, { startsIn: 72 * HOUR, seats: 1 });
    const order = await buy(rider, [far]);
    const [ticket] = order.tickets;
    const oldQr = (await rider.get(`/payments/tickets/${ticket._id}`)).body.data.qrToken;

    const stranger = await t.user();
    assert.equal((await stranger.patch(`/payments/tickets/${ticket._id}/holder`, manualHolder())).status, 404);
    const changed = await rider.patch(`/payments/tickets/${ticket._id}/holder`, manualHolder({ fullName: "Nuevo Titular" }));
    assert.equal(changed.status, 200, JSON.stringify(changed.body));
    assert.deepEqual([changed.body.data.holder.fullName, changed.body.data.qrVersion], ["Nuevo Titular", 2]);
    assert.notEqual(changed.body.data.qrToken, oldQr);

    // El QR viejo, a 1 h de la salida, ya no entra
    await Ticket.updateOne({ _id: ticket._id }, { startAt: new Date(Date.now() + HOUR), endAt: new Date(Date.now() + 5 * HOUR) });
    const scan = await host.post("/payments/check-ins", { token: oldQr });
    assert.deepEqual([scan.status, scan.body.code], [409, "QR_SUPERSEDED"]);
    // Y a menos de 24 h ya no se cambia
    const late = await rider.patch(`/payments/tickets/${ticket._id}/holder`, manualHolder());
    assert.deepEqual([late.status, late.body.code], [409, "HOLDER_CHANGE_CLOSED"]);
  });
});

describe("el guía", () => {
  it("el QR: de otra clave, otra audiencia o caducado, 400 QR_INVALID", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const order = await buy(rider, [lineFor(host)]);
    const [ticket] = order.tickets;
    const sign = (key, { aud = QR_AUDIENCE, exp = "1h" } = {}) =>
      new SignJWT({ tid: ticket._id, did: ticket.departureId, v: 1 })
        .setProtectedHeader({ alg: "EdDSA", kid: t.app.ticketKeys.kid })
        .setIssuer(QR_ISSUER)
        .setAudience(aud)
        .setIssuedAt()
        .setExpirationTime(exp)
        .sign(key);
    const { privateKey: otherKey } = await generateKeyPair("EdDSA");
    for (const token of [
      await sign(otherKey),
      await sign(t.app.ticketKeys.privateKey, { aud: "otra-app" }),
      await sign(t.app.ticketKeys.privateKey, { exp: Math.floor(Date.now() / 1000) - 60 }),
      "no.es.unqr-de-verdad-para-nada",
    ]) {
      const response = await host.post("/payments/check-ins", { token });
      assert.deepEqual([response.status, response.body.code], [400, "QR_INVALID"]);
    }
    // El bueno, sí
    const good = await sign(t.app.ticketKeys.privateKey);
    assert.equal((await host.post("/payments/check-ins", { token: good })).status, 200);
  });

  it("diez escaneos a la vez: entra una sola vez; los demás, 409 ALREADY_CHECKED_IN con checkedInAt", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const order = await buy(rider, [lineFor(host)]);
    const [ticket] = order.tickets;
    const { qrToken } = (await rider.get(`/payments/tickets/${ticket._id}`)).body.data;
    const responses = await Promise.all(Array.from({ length: 10 }, () => host.post("/payments/check-ins", { token: qrToken })));
    const ok = responses.filter((response) => response.status === 200);
    assert.equal(ok.length, 1, JSON.stringify(responses.map((r) => r.body.code)));
    const [entered] = ok;
    assert.deepEqual(
      [entered.body.data.ticket.holder.fullName, entered.body.data.ticket.holder.documentType, entered.body.data.ticket.holder.documentLast4],
      [ticket.holder.fullName, "dni", ticket.holder.documentLast4]
    );
    assert.deepEqual(entered.body.data.counters, { checkedIn: 1, valid: 1, sold: 2 });
    assert.equal(entered.body.data.experience.title, "Pirineo en moto");
    for (const response of responses.filter((r) => r.status !== 200)) {
      assert.deepEqual([response.status, response.body.code, response.body.checkedInAt], [409, "ALREADY_CHECKED_IN", entered.body.data.ticket.checkedInAt]);
    }
  });

  it("permisos y ventana: otro anfitrión o un rider, 403; fuera de la ventana, 409 CHECKIN_OUT_OF_WINDOW; por código, también", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const order = await buy(rider, [lineFor(host), lineFor(host, { startsIn: 72 * HOUR })]);
    const [near, far] = [order.tickets.find((x) => new Date(x.startAt) - Date.now() < 2 * HOUR), order.tickets.find((x) => new Date(x.startAt) - Date.now() > 2 * HOUR)];
    const otherHost = await t.user({ role: "host" });
    assert.equal((await otherHost.post("/payments/check-ins", { ticketCode: near.code })).status, 403);
    assert.equal((await rider.post("/payments/check-ins", { ticketCode: near.code })).status, 403);
    const early = await host.post("/payments/check-ins", { ticketCode: far.code });
    assert.deepEqual([early.status, early.body.code], [409, "CHECKIN_OUT_OF_WINDOW"]);
    const manual = await host.post("/payments/check-ins", { ticketCode: near.code.toLowerCase() });
    assert.deepEqual([manual.status, manual.body.data.ticket.checkInMethod], [200, "manual"]);
    assert.equal((await admin.post("/payments/check-ins", { ticketCode: "RTL-TKT-000000-AAAAA" })).status, 404);
  });

  it("deshacer: en los 10 minutos siguientes; después, 409 CHECKIN_UNDO_EXPIRED", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const order = await buy(rider, [lineFor(host)]);
    const [a, b] = order.tickets;
    await host.post("/payments/check-ins", { ticketCode: a.code });
    const undone = await host.delete(`/payments/check-ins/${a._id}`);
    assert.deepEqual([undone.status, undone.body.data.ticket.state, undone.body.data.counters.checkedIn], [200, "valid", 0]);
    assert.equal((await host.delete(`/payments/check-ins/${a._id}`)).body.code, "NOT_CHECKED_IN");

    await host.post("/payments/check-ins", { ticketCode: b.code });
    await Ticket.updateOne({ _id: b._id }, { checkedInAt: new Date(Date.now() - 11 * 60 * 1000) });
    const late = await host.delete(`/payments/check-ins/${b._id}`);
    assert.deepEqual([late.status, late.body.code], [409, "CHECKIN_UNDO_EXPIRED"]);
    assert.equal(await AccessLog.countDocuments({ ticketId: a._id, action: "check_in_undo" }), 1);
  });

  it("mis salidas y la lista de asistentes: el anfitrión dueño o el admin (queda registrado); otro anfitrión, 404", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const line = lineFor(host);
    const order = await buy(rider, [line]);
    await host.post("/payments/check-ins", { ticketCode: order.tickets[0].code });

    const departures = await host.get("/payments/host/departures");
    assert.equal(departures.status, 200);
    assert.deepEqual(
      departures.body.data.map((d) => [d.departureId, d.sold, d.checkedIn, d.experienceTitle]),
      [[line.departureId, 2, 1, "Pirineo en moto"]]
    );
    const list = await host.get(`/payments/host/departures/${line.departureId}/attendees`);
    assert.equal(list.status, 200);
    assert.equal(list.body.data.attendees.length, 2);
    assert.ok(list.body.data.attendees.every((a) => a.documentType === "dni" && a.documentLast4 && !("documentHash" in a)));
    assert.deepEqual(list.body.data.counters, { checkedIn: 1, valid: 1, sold: 2 });

    const otherHost = await t.user({ role: "host" });
    assert.equal((await otherHost.get(`/payments/host/departures/${line.departureId}/attendees`)).status, 404);
    assert.equal((await rider.get(`/payments/host/departures`)).status, 403);
    assert.equal((await admin.get(`/payments/host/departures/${line.departureId}/attendees`)).status, 200);
    const logs = await AccessLog.find({ departureId: line.departureId, action: "attendees" }).lean();
    assert.deepEqual(logs.map((log) => log.actorRole).sort(), ["admin", "host"]);
  });
});

describe("los barridos", () => {
  it("al terminar la salida, las valid sin escanear pasan a no_show; 30 días después se borra el documento", async () => {
    const host = await t.user({ role: "host" });
    const rider = await t.user();
    const line = lineFor(host);
    const order = await buy(rider, [line]);
    await host.post("/payments/check-ins", { ticketCode: order.tickets[0].code });

    const afterEnd = new Date(new Date(line.endAt).getTime() + 60 * 1000);
    await sweepTickets(afterEnd);
    const states = (await ticketsOf(order._id)).map((ticket) => ticket.state).sort();
    assert.deepEqual(states, ["checked_in", "no_show"]);
    assert.equal(await HolderLock.countDocuments({ departureId: line.departureId }), 2);

    await sweepTickets(new Date(new Date(line.endAt).getTime() + 29 * 24 * HOUR));
    assert.ok((await ticketsOf(order._id)).every((ticket) => ticket.holder.documentLast4));

    const { documentsErased } = await sweepTickets(new Date(new Date(line.endAt).getTime() + 31 * 24 * HOUR));
    assert.ok(documentsErased >= 2);
    for (const ticket of await ticketsOf(order._id)) {
      assert.deepEqual([ticket.holder.documentLast4, ticket.holder.documentHash, ticket.holder.documentType], [null, null, "dni"]);
      assert.ok(ticket.holder.documentErasedAt);
      assert.ok(ticket.holder.fullName);
    }
    assert.equal(await HolderLock.countDocuments({ departureId: line.departureId }), 0);
  });
});
