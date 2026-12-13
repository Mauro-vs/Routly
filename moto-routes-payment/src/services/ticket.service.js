import { createLocalJWKSet, jwtVerify, SignJWT } from "jose";
import { TICKET_ALGORITHM } from "../config/keys.js";
import { accessLogRepository } from "../repositories/accessLog.repository.js";
import { holderLockRepository } from "../repositories/holderLock.repository.js";
import { orderItemRepository } from "../repositories/orderItem.repository.js";
import { ticketRepository } from "../repositories/ticket.repository.js";
import { conflict, createError, forbidden, notFound, withCode } from "../utils/errors.js";
import { withTransaction } from "../utils/transaction.js";
import { createHolderService, duplicateHolder } from "./holder.service.js";
import { presentHolder } from "./order.presenter.js";

/*
 * Las entradas después de comprarlas: mis entradas con su QR, cambiar el titular, lo del guía
 * (salidas, asistentes, check-in y deshacerlo) y los barridos (no_show y borrado del documento).
 *
 * El QR es un JWS compacto EdDSA (Ed25519) firmado con la clave de config/keys.js:
 *   cabecera { alg: EdDSA, kid, typ: JWT }
 *   payload  { tid: ticketId, did: departureId, v: qrVersion, iss: routly-payments,
 *              aud: routly-checkin, iat, exp: fin de la salida + 24 h }
 * Sin datos personales. No se guarda: se firma al pedir la entrada, y con la misma versión sale
 * siempre el mismo (iat es el alta de la entrada y Ed25519 firma de forma determinista). Al cambiar
 * de titular sube qrVersion y los QR anteriores dejan de valer (QR_SUPERSEDED).
 */
export const QR_ISSUER = "routly-payments";
export const QR_AUDIENCE = "routly-checkin";
const HOUR = 60 * 60 * 1000;
const QR_VALID_AFTER_END_MS = 24 * HOUR;
// El check-in, desde 2 h antes de la salida hasta que termina; deshacerlo, en los 10 min siguientes
const CHECKIN_OPENS_BEFORE_MS = 2 * HOUR;
const UNDO_WINDOW_MS = 10 * 60 * 1000;
// Cambiar el titular, hasta 24 h antes de la salida
const HOLDER_CHANGE_UNTIL_MS = 24 * HOUR;
// El documento de los titulares se borra 30 días después de la salida (RGPD)
export const DOCUMENT_RETENTION_DAYS = 30;

const ticketNotFound = () => withCode(notFound("Ticket"), "TICKET_NOT_FOUND");
const qrInvalid = () => withCode(createError("This QR code is not a valid Routly ticket", 400), "QR_INVALID");
const isAdmin = (user) => user.role === "admin";
const sameId = (a, b) => String(a) === String(b);

/**
 * Los barridos de las entradas (los lanza server.js cada minuto con el de los pedidos):
 *   - no_show: las valid de salidas ya terminadas no vinieron
 *   - RGPD: 30 días después de la salida se borran documentLast4 y documentHash de sus titulares, y
 *     las claves de holder_locks de esas salidas
 */
export async function sweepTickets(now = new Date()) {
  const { modifiedCount: noShows } = await ticketRepository.markNoShows(now);
  const before = new Date(now.getTime() - DOCUMENT_RETENTION_DAYS * 24 * HOUR);
  const { erased, departureIds } = await ticketRepository.eraseDocuments(before, now);
  if (departureIds.length > 0) await holderLockRepository.deleteByDepartures(departureIds);
  return { noShows, documentsErased: erased };
}

export function createTicketService({ ticketKeys, stockClient, config }) {
  const holderService = createHolderService({ stockClient, pepper: config.holders.pepper });
  const verificationKeys = createLocalJWKSet(ticketKeys.jwks);

  function signQr(ticket) {
    return new SignJWT({ tid: String(ticket._id), did: String(ticket.departureId), v: ticket.qrVersion })
      .setProtectedHeader({ alg: TICKET_ALGORITHM, kid: ticketKeys.kid, typ: "JWT" })
      .setIssuer(QR_ISSUER)
      .setAudience(QR_AUDIENCE)
      .setIssuedAt(Math.floor(new Date(ticket.createdAt).getTime() / 1000))
      .setExpirationTime(Math.floor((new Date(ticket.endAt).getTime() + QR_VALID_AFTER_END_MS) / 1000))
      .sign(ticketKeys.privateKey);
  }

  /** Comprueba un QR: firma, emisor, audiencia y caducidad. Devuelve { tid, did, v } o 400 QR_INVALID */
  async function verifyQr(token, now) {
    try {
      const { payload } = await jwtVerify(token, verificationKeys, {
        algorithms: [TICKET_ALGORITHM],
        issuer: QR_ISSUER,
        audience: QR_AUDIENCE,
        currentDate: now,
      });
      if (typeof payload.tid !== "string" || typeof payload.did !== "string" || !Number.isInteger(payload.v)) throw qrInvalid();
      return payload;
    } catch {
      throw qrInvalid();
    }
  }

  // Lo que ve quien tiene la entrada: con la experiencia (la foto de la compra) y, si es valid, el QR
  // user: quien la pide (boughtByMe: la compró él, así la web sabe si puede cambiar el titular)
  async function present(ticket, item, user, { withQr = true } = {}) {
    return {
      _id: ticket._id,
      code: ticket.code,
      state: ticket.state,
      orderId: ticket.orderId,
      departureId: ticket.departureId,
      experienceId: ticket.experienceId,
      startAt: ticket.startAt,
      endAt: ticket.endAt,
      priceCents: ticket.priceCents,
      holder: presentHolder(ticket.holder),
      qrVersion: ticket.qrVersion,
      boughtByMe: Boolean(user) && sameId(ticket.userId, user.id),
      checkedInAt: ticket.checkedInAt ?? null,
      experience: item
        ? {
            title: item.experienceTitle,
            slug: item.experienceSlug,
            coverImage: item.coverImage ?? null,
            meetingPoint: item.meetingPoint ?? null,
            departureSku: item.departureSku,
          }
        : null,
      qrToken: withQr && ticket.state === "valid" ? await signQr(ticket) : null,
    };
  }

  async function presentMany(tickets, user, options) {
    const items = await orderItemRepository.findByIds([...new Set(tickets.map((ticket) => String(ticket.orderItemId)))]);
    const byId = new Map(items.map((item) => [String(item._id), item]));
    return Promise.all(tickets.map((ticket) => present(ticket, byId.get(String(ticket.orderItemId)), user, options)));
  }

  const isHolder = (user, ticket) => Boolean(user.email) && ticket.holder?.email === String(user.email).toLowerCase();

  // El anfitrión de la salida (hostUserId, la foto de la compra) o el admin. Si no, 403
  function assertGuide(user, ticket) {
    if (isAdmin(user) || sameId(ticket.hostUserId, user.id)) return;
    throw forbidden();
  }

  const log = (user, action, { departureId = null, ticketId = null, requestId = null }) =>
    accessLogRepository
      .record({ actorId: user.id, actorRole: user.role, action, departureId, ticketId, requestId })
      .catch((error) => console.error(`[${requestId ?? "-"}] Access log failed: ${error.message}`));

  async function counters(departureId) {
    const { sold, checkedIn, pending } = await ticketRepository.countsByDeparture(departureId);
    return { checkedIn, valid: pending, sold };
  }

  return {
    signQr,
    verifyQr,

    /** Mis entradas: las que compré y las que están a mi nombre. when: upcoming | past */
    async mine(user, { when, page, limit, now = new Date() }) {
      const [tickets, total] = await ticketRepository.findMine({ userId: user.id, email: String(user.email ?? "").toLowerCase() }, { when, now, skip: (page - 1) * limit, limit });
      return { data: await presentMany(tickets, user), total };
    },

    /** Una entrada con su QR: el comprador, su titular (por el correo de su cuenta) o el admin */
    async get(user, id, { requestId } = {}) {
      const ticket = await ticketRepository.findById(id);
      const own = ticket && (sameId(ticket.userId, user.id) || isHolder(user, ticket));
      if (!ticket || (!own && !isAdmin(user))) throw ticketNotFound();
      if (!own) log(user, "ticket", { departureId: ticket.departureId, ticketId: ticket._id, requestId });
      const [presented] = await presentMany([ticket], user);
      return presented;
    },

    /**
     * El comprador cambia el titular (hasta 24 h antes de la salida). Sube qrVersion: el QR anterior
     * deja de valer. El documento nuevo no puede estar ya en esa salida (DUPLICATE_HOLDER).
     */
    async changeHolder(user, id, input, { requestId, now = new Date() } = {}) {
      const ticket = await ticketRepository.findById(id);
      if (!ticket || !sameId(ticket.userId, user.id)) throw ticketNotFound();
      if (!["pending_payment", "valid"].includes(ticket.state)) {
        throw withCode(conflict(`A ${ticket.state} ticket cannot change its holder`), "TICKET_NOT_VALID");
      }
      if (now.getTime() > new Date(ticket.startAt).getTime() - HOLDER_CHANGE_UNTIL_MS) {
        throw withCode(conflict("The holder can be changed until 24 hours before the departure"), "HOLDER_CHANGE_CLOSED");
      }
      holderService.assertAvailable();
      const [item] = await orderItemRepository.findByIds([ticket.orderItemId]);
      const holder = await holderService.resolveOne(user, input, { requestId, requiresDocument: item?.requiresDocument !== false });

      const changed = await withTransaction(async (session) => {
        if (holder.documentHash) {
          const claimed = await holderLockRepository.claim({ departureId: ticket.departureId, documentHash: holder.documentHash, ticketId: ticket._id }, { session });
          if (!claimed) throw duplicateHolder("documentNumber");
        }
        return ticketRepository.changeHolder(ticket._id, { fromVersion: ticket.qrVersion, states: ["pending_payment", "valid"], holder }, { session });
      });
      if (!changed) throw withCode(conflict("The ticket changed meanwhile, please try again"), "TICKET_CHANGED");
      return present(changed, item, user);
    },

    /** Las salidas del anfitrión que no han terminado (el admin, todas), con vendidas y entradas */
    async departures(user, { now = new Date() } = {}) {
      const rows = await ticketRepository.departuresSummary({ hostUserId: isAdmin(user) ? null : user.id, now });
      const snapshots = await orderItemRepository.snapshotsByDeparture(rows.map((row) => row._id));
      return rows.map((row) => {
        const item = snapshots.get(String(row._id));
        return {
          departureId: row._id,
          experienceId: row.experienceId,
          hostUserId: row.hostUserId,
          experienceTitle: item?.experienceTitle ?? null,
          coverImage: item?.coverImage ?? null,
          departureSku: item?.departureSku ?? null,
          startAt: row.startAt,
          endAt: row.endAt,
          sold: row.sold,
          checkedIn: row.checkedIn,
          pendingPayment: row.pendingPayment,
        };
      });
    },

    /** La lista de asistentes de una salida: el anfitrión dueño o el admin. Queda registrado */
    async attendees(user, departureId, { requestId } = {}) {
      const any = await ticketRepository.findOneByDeparture(departureId);
      if (!any) {
        if (isAdmin(user)) return { departureId, experienceTitle: null, startAt: null, endAt: null, attendees: [], counters: { checkedIn: 0, valid: 0, sold: 0 } };
        throw withCode(notFound("Departure"), "DEPARTURE_NOT_FOUND");
      }
      // A otro anfitrión, como si no existiera
      if (!isAdmin(user) && !sameId(any.hostUserId, user.id)) throw withCode(notFound("Departure"), "DEPARTURE_NOT_FOUND");
      log(user, "attendees", { departureId, requestId });

      const [tickets, snapshots, counts] = await Promise.all([
        ticketRepository.findSoldByDeparture(departureId),
        orderItemRepository.snapshotsByDeparture([departureId]),
        counters(departureId),
      ]);
      const item = snapshots.get(String(departureId));
      return {
        departureId: any.departureId,
        experienceTitle: item?.experienceTitle ?? null,
        departureSku: item?.departureSku ?? null,
        startAt: any.startAt,
        endAt: any.endAt,
        attendees: tickets.map((ticket) => ({
          ticketId: ticket._id,
          code: ticket.code,
          state: ticket.state,
          fullName: ticket.holder?.fullName ?? null,
          documentType: ticket.holder?.documentType ?? null,
          documentLast4: ticket.holder?.documentLast4 ?? null,
          checkedInAt: ticket.checkedInAt ?? null,
          checkInMethod: ticket.checkInMethod ?? null,
        })),
        counters: counts,
      };
    },

    /**
     * El check-in: { token } (el QR) o { ticketCode } (tecleado). Comprueba el QR, la versión, que
     * quien escanea es el anfitrión de la salida (o el admin) y la ventana (desde 2 h antes hasta el
     * final), y marca la entrada con una escritura condicional: entra una sola vez.
     */
    async checkIn(user, { token, ticketCode }, { requestId, now = new Date() } = {}) {
      let ticket;
      let qr = null;
      if (token) {
        qr = await verifyQr(token, now);
        ticket = await ticketRepository.findById(qr.tid);
        if (!ticket || !sameId(ticket.departureId, qr.did)) throw qrInvalid();
      } else {
        ticket = await ticketRepository.findByCode(ticketCode);
        if (!ticket) throw ticketNotFound();
      }
      assertGuide(user, ticket);
      if (qr && qr.v !== ticket.qrVersion) {
        throw withCode(conflict("This QR code was replaced by a newer one (the holder changed)"), "QR_SUPERSEDED");
      }
      const opens = new Date(ticket.startAt).getTime() - CHECKIN_OPENS_BEFORE_MS;
      if (now.getTime() < opens || now.getTime() > new Date(ticket.endAt).getTime()) {
        const error = withCode(conflict("Check-in is open from 2 hours before the departure until it ends"), "CHECKIN_OUT_OF_WINDOW");
        error.extra = { startAt: ticket.startAt, endAt: ticket.endAt };
        throw error;
      }

      const method = qr ? "qr" : "manual";
      const updated = await ticketRepository.checkIn(ticket._id, { qrVersion: qr?.v, by: user.id, method, at: now });
      log(user, "check_in", { departureId: ticket.departureId, ticketId: ticket._id, requestId });
      if (!updated) {
        const current = await ticketRepository.findById(ticket._id);
        if (current.state === "checked_in") {
          const error = withCode(conflict("This ticket has already been checked in"), "ALREADY_CHECKED_IN");
          error.extra = { checkedInAt: current.checkedInAt, holder: { fullName: current.holder?.fullName ?? null } };
          throw error;
        }
        if (qr && current.qrVersion !== qr.v) throw withCode(conflict("This QR code was replaced by a newer one (the holder changed)"), "QR_SUPERSEDED");
        const error = withCode(conflict(`This ticket is ${current.state}`), "TICKET_NOT_VALID");
        error.extra = { state: current.state };
        throw error;
      }

      const [snapshots, counts] = await Promise.all([orderItemRepository.snapshotsByDeparture([updated.departureId]), counters(updated.departureId)]);
      const item = snapshots.get(String(updated.departureId));
      return {
        ticket: {
          _id: updated._id,
          code: updated.code,
          state: updated.state,
          checkedInAt: updated.checkedInAt,
          checkInMethod: updated.checkInMethod,
          holder: {
            fullName: updated.holder?.fullName ?? null,
            documentType: updated.holder?.documentType ?? null,
            documentLast4: updated.holder?.documentLast4 ?? null,
          },
        },
        experience: { title: item?.experienceTitle ?? null, departureId: updated.departureId, startAt: updated.startAt, endAt: updated.endAt },
        counters: counts,
      };
    },

    /** Deshacer un check-in (una equivocación) en los 10 minutos siguientes */
    async undoCheckIn(user, ticketId, { requestId, now = new Date() } = {}) {
      const ticket = await ticketRepository.findById(ticketId);
      if (!ticket) throw ticketNotFound();
      assertGuide(user, ticket);
      if (ticket.state !== "checked_in") throw withCode(conflict("This ticket is not checked in"), "NOT_CHECKED_IN");
      const undone = await ticketRepository.undoCheckIn(ticket._id, { since: new Date(now.getTime() - UNDO_WINDOW_MS) });
      if (!undone) throw withCode(conflict("A check-in can be undone only in the 10 minutes after it"), "CHECKIN_UNDO_EXPIRED");
      log(user, "check_in_undo", { departureId: ticket.departureId, ticketId: ticket._id, requestId });
      return { ticket: { _id: undone._id, code: undone.code, state: undone.state }, counters: await counters(undone.departureId) };
    },
  };
}
