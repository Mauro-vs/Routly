import { restoredStatus, statusFromActive } from "../models/status.js";
import { bookingRepository } from "../repositories/booking.repository.js";
import { reservationRepository } from "../repositories/seatReservation.repository.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { bikeRepository } from "../repositories/bike.repository.js";
import { experienceRepository } from "../repositories/experience.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { canModifyDeparture, canModifyExperience, isAdminUser } from "../utils/access.js";
import { conflict, fieldError, forbidden, notFound, withCode } from "../utils/errors.js";
import { madridDateParts } from "../utils/dates.js";
import { buildSku } from "../utils/sku.js";
import { buildSlug } from "../utils/slugify.js";
import { departureListQuery } from "../schemas/departure.schema.js";
import { findList } from "../utils/listQuery.js";
import {
  assertHasChanges,
  assertReference,
  assertRestorable,
  confirmReferences,
  ensureWritten,
  findCurrent,
  findExisting,
  findRestorable,
} from "./references.js";
import { bikeService } from "./bike.service.js";
import { assertVisible, PUBLIC, scopeFilter } from "./visibility.js";

const SKU_TYPE = "DEP";
const SKU_ATTEMPTS = 3;

// "ruta-del-vino-2026-11-08-c3d4e5": título de la experiencia y día de salida (hora de Madrid)
function departureSlug(experienceTitle, startAt, id) {
  const { year, month, day } = madridDateParts(startAt);
  return buildSlug(`${experienceTitle} ${year}-${month}-${day}`, id);
}

// Las plazas tienen que caber entre el mínimo y el máximo de participantes de la experiencia
function assertCapacity(capacity, experience) {
  if (capacity > experience.maxParticipants) {
    throw fieldError(
      "capacity",
      "capacity must be less than or equal to the experience maxParticipants"
    );
  }
  if (capacity < experience.minParticipants) {
    throw fieldError(
      "capacity",
      "capacity must be greater than or equal to the experience minParticipants"
    );
  }
}

// Una salida cancelada no se reabre, y solo se marca como realizada cuando ya ha terminado
function assertState(state, currentState, endAt) {
  if (currentState === "cancelled" && state !== "cancelled") {
    throw fieldError("state", "state of a cancelled departure cannot be changed");
  }
  if (state === "completed" && endAt > new Date()) {
    throw fieldError("state", "state cannot be completed before the departure ends");
  }
}

// Una experiencia no puede tener dos salidas a la misma hora
async function assertFreeStart(experienceId, startAt, excludeId) {
  const filter = { experienceId, startAt };
  if (excludeId) filter._id = { $ne: excludeId };
  if (await departureRepository.exists(filter)) {
    throw fieldError("startAt", "startAt already has a departure of this experience");
  }
}

// Al crear y al cambiar la fecha: una salida no puede empezar en el pasado
function assertFuture(startAt) {
  if (startAt <= new Date()) {
    throw fieldError("startAt", "startAt must be in the future");
  }
}

// ABAC: el admin, con todas; un anfitrión, solo con las salidas de sus experiencias
async function withHost(experience) {
  return experience && { ...experience, host: await hostRepository.findPlainById(experience.hostId) };
}

async function assertOwnExperience(actor, experience) {
  if (isAdminUser(actor)) return;
  if (!canModifyExperience(actor, await withHost(experience))) throw forbidden();
}

async function assertOwnDeparture(actor, departure) {
  if (isAdminUser(actor)) return;
  const experience = await withHost(await experienceRepository.findPlainById(departure.experienceId));
  if (!canModifyDeparture(actor, { ...departure, experience })) throw forbidden();
}

const experienceReference = (id) => ({
  repository: experienceRepository,
  id,
  field: "experienceId",
  resource: "experience",
});

// guideBike: la moto del guía de ese día, o la de su experiencia (o null)
const withGuideBikes = (departures, scope) =>
  bikeService.attachGuideBikes(
    departures,
    (departure) => departure.guideBikeId ?? departure.experience?.guideBikeId,
    scope
  );

// Las plazas ocupadas: las de reservas pagadas (seatsBooked) y las apartadas por pedidos sin pagar
// (seatsHeld)
const seatsTakenOf = (departure) => (departure.seatsBooked ?? 0) + (departure.seatsHeld ?? 0);

/**
 * Las plazas libres de una salida: la capacidad menos las ocupadas. Es lo que enseñan la tienda y
 * el carrito, y lo mismo que comprueba departureRepository.hold al apartarlas. Nunca negativo, por
 * si una salida antigua llegara con más reservas que plazas.
 */
export const seatsLeftOf = (departure) => Math.max(0, departure.capacity - seatsTakenOf(departure));

// Lo que se enseña de una salida además de lo suyo: la moto del guía, las plazas reservadas y
// libres, y si está completa (la web la enseña, pero no deja reservarla). Las apartadas (seatsHeld)
// solo las ve el panel: en la tienda ya están descontadas de seatsLeft
async function present(departures, scope) {
  return (await withGuideBikes(departures, scope)).map(({ seatsHeld = 0, ...departure }) => {
    const seatsLeft = seatsLeftOf({ ...departure, seatsHeld });
    return {
      ...departure,
      seatsBooked: departure.seatsBooked ?? 0,
      ...(scope !== PUBLIC && { seatsHeld }),
      seatsLeft,
      isFull: seatsLeft === 0,
    };
  });
}

// No se puede dejar una salida con menos plazas de las que ya están ocupadas (pagadas o apartadas):
// 409, como bajar el máximo de una experiencia por debajo de sus salidas (DATABASE.md, 14.3)
function assertSeatsBookedFit(capacity, departure) {
  if (capacity < seatsTakenOf(departure)) {
    throw conflict("capacity is lower than the seats already booked");
  }
}

// Una salida con reservas que ocupan plaza (sin pagar o pagadas) no se puede eliminar ni desactivar:
// desaparecería de la tienda con riders dentro. Primero hay que cancelar esas reservas. Mientras
// convivan los dos flujos (hasta la fase 4), las de los pedidos de la API y las plazas de los de pagos
async function assertNoActiveBookings(departureId) {
  const [bookings, reservations] = await Promise.all([
    bookingRepository.hasActiveForDeparture(departureId),
    reservationRepository.hasActiveForDeparture(departureId),
  ]);
  if (bookings || reservations) {
    throw withCode(conflict("Departure has active bookings"), "DEPARTURE_HAS_BOOKINGS");
  }
}

const isSkuClash = (error) => error?.code === 11000 && error.keyPattern?.sku !== undefined;

export const departureService = {
  // scope (services/visibility.js): en PUBLIC, sin las de una experiencia oculta
  // Listado con query params (utils/listQuery.js): filtros, búsqueda, orden y página.
  async search(query = {}, scope) {
    const page = await findList(departureRepository, await departureListQuery.build(query, await scopeFilter("departure", scope)));
    return { ...page, items: await present(page.items, scope) };
  },

  // /actives e /inactives: lo mismo que ?status=
  async listByActive(isActive, scope) {
    return (await departureService.search({ status: isActive ? "active" : "inactive" }, scope)).items;
  },

  async listDeleted() {
    return present(await departureRepository.findDeleted());
  },

  async getById(id, scope) {
    const departure = await findExisting(departureRepository, id, "Departure");
    await assertVisible(departureRepository, "departure", departure, scope, "Departure");
    return (await present([departure], scope))[0];
  },

  async getBySlug(slug, scope) {
    const departure = await departureRepository.findBySlug(slug);
    if (!departure) throw notFound("Departure");
    await assertVisible(departureRepository, "departure", departure, scope, "Departure");
    return (await present([departure], scope))[0];
  },

  // Llega ya en mayúsculas: lo normaliza skuParamSchema
  async getBySku(sku, scope) {
    const departure = await departureRepository.findBySku(sku);
    if (!departure) throw notFound("Departure");
    await assertVisible(departureRepository, "departure", departure, scope, "Departure");
    return (await present([departure], scope))[0];
  },

  async create(data, actor) {
    const experience = await assertReference(
      experienceRepository,
      data.experienceId,
      "experienceId",
      "experience"
    );
    await assertOwnExperience(actor, experience);
    if (data.guideBikeId) await bikeService.assertGuideBike(data.guideBikeId, experience.hostId);

    assertFuture(data.startAt);
    assertCapacity(data.capacity, experience);
    assertState(data.state ?? "scheduled", undefined, data.endAt);
    await assertFreeStart(data.experienceId, data.startAt);

    // El slug lleva el sufijo del _id: hay que conocerlo antes de crear
    const _id = departureRepository.generateId();
    const slug = departureSlug(experience.title, data.startAt, _id);

    // El SKU es aleatorio: si coincide con uno existente (casi imposible), se genera otro
    for (let attempt = 1; attempt <= SKU_ATTEMPTS; attempt++) {
      try {
        await departureRepository.create({ ...data, _id, slug, sku: buildSku(SKU_TYPE) });
        // Sin transacciones: la experiencia tiene que seguir viva después de escribir
        const references = [
          experienceReference(data.experienceId),
          ...(data.guideBikeId ? [bikeService.guideReference(data.guideBikeId)] : []),
        ];
        await confirmReferences(references, () => departureRepository.deleteCreatedById(_id));
        return departureService.getById(_id);
      } catch (error) {
        if (!isSkuClash(error)) throw error;
      }
    }
    throw new Error(`Could not generate a unique SKU after ${SKU_ATTEMPTS} attempts`);
  },

  // experienceId no llega: no se puede cambiar. El SKU tampoco cambia nunca.
  async update(id, data, actor) {
    assertHasChanges(data);

    const departure = await findCurrent(departureRepository, id, "Departure");
    await assertOwnDeparture(actor, departure);
    const experience = await experienceRepository.findPlainById(departure.experienceId);
    // No debería pasar (una experiencia con salidas no se puede eliminar), pero sin ella
    // no se puede calcular el slug ni comprobar las plazas
    if (!experience) {
      throw conflict("Cannot update: experienceId references a deleted experience");
    }

    if (data.startAt !== undefined) assertFuture(data.startAt);

    const startAt = data.startAt ?? departure.startAt;
    const endAt = data.endAt ?? departure.endAt;
    if (endAt <= startAt) throw fieldError("endAt", "endAt must be after startAt");

    if (data.capacity !== undefined) {
      assertCapacity(data.capacity, experience);
      assertSeatsBookedFit(data.capacity, departure);
    }
    if (data.guideBikeId) await bikeService.assertGuideBike(data.guideBikeId, experience.hostId);
    if (data.state !== undefined || data.endAt !== undefined) {
      assertState(data.state ?? departure.state, departure.state, endAt);
    }
    if (data.startAt !== undefined) {
      await assertFreeStart(departure.experienceId, data.startAt, id);
    }

    // El slug sí sigue a la fecha de salida
    const changes = data.startAt
      ? { ...data, slug: departureSlug(experience.title, data.startAt, id) }
      : data;

    ensureWritten(await departureRepository.updateById(id, changes), "Departure");
    if (data.guideBikeId) {
      await confirmReferences([bikeService.guideReference(data.guideBikeId)], () =>
        departureRepository.updateById(id, { guideBikeId: departure.guideBikeId ?? null })
      );
    }
    return departureService.getById(id);
  },

  // El slug de una salida lleva el título de su experiencia: si cambia, se rehacen
  // todos, también los de las salidas eliminadas (pueden restaurarse)
  async renameExperience(experienceId, title) {
    const departures = await departureRepository.findAllByExperience(experienceId);
    if (departures.length === 0) return;

    await departureRepository.updateSlugs(
      departures.map(({ _id, startAt }) => ({ _id, slug: departureSlug(title, startAt, _id) }))
    );
  },

  // Si ya tiene ese estado, se devuelve tal cual: no se escribe ni cambia updatedAt
  async setActive(id, isActive, actor) {
    const current = await findCurrent(departureRepository, id, "Departure");
    await assertOwnDeparture(actor, current);
    if (current.isActive === isActive) return departureService.getById(id);
    if (!isActive) await assertNoActiveBookings(id);
    return departureService.update(id, { status: statusFromActive(isActive) }, actor);
  },

  async remove(id, actor) {
    await assertOwnDeparture(actor, await findCurrent(departureRepository, id, "Departure"));
    await assertNoActiveBookings(id);
    ensureWritten(await departureRepository.softDeleteById(id), "Departure");
  },

  async restore(id, isActive, actor) {
    const deleted = await findRestorable(departureRepository, id, "Departure");
    await assertOwnDeparture(actor, deleted);

    await assertRestorable(experienceRepository, deleted.experienceId, "experienceId", "experience");
    if (deleted.guideBikeId && !(await bikeRepository.findPlainById(deleted.guideBikeId))) {
      throw conflict("Cannot restore: guideBikeId references a deleted bike");
    }

    await departureRepository.restoreById(id, restoredStatus(isActive));
    await confirmReferences([experienceReference(deleted.experienceId)], () =>
      departureRepository.softDeleteById(id, deleted.deletedAt)
    );
    return departureService.getById(id);
  },
};
