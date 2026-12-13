import mongoose from "mongoose";
import { Departure, SEATS_TAKEN } from "../models/departure.model.js";
import { toUpdate } from "../utils/update.js";

// guideBikeId de la experiencia: la salida hereda su moto del guía
const withExperience = (query) => query.populate("experience", "title slug guideBikeId");

/**
 * Una salida reservable: activa, programada, que todavía no ha empezado y con alguna plaza libre.
 * La usan los filtros de experiencias por sus salidas y el precio "desde". La comparación de
 * plazas va en $expr: es entre campos del mismo documento.
 */
export const reservable = (now = new Date()) => ({
  isActive: true,
  state: "scheduled",
  startAt: { $gte: now },
  $expr: { $lt: [SEATS_TAKEN, "$capacity"] },
});

export const departureRepository = {
  // Por fecha de salida, de la más próxima a la más lejana
  findAll(filter = {}, { sort = { startAt: 1 }, skip = 0, limit = 0 } = {}) {
    return withExperience(Departure.find(filter).sort(sort).skip(skip).limit(limit)).lean();
  },

  // El total de un listado paginado (utils/listQuery.js): el mismo filtro, sin los eliminados
  count(filter = {}) {
    return Departure.countDocuments(filter);
  },

  findDeleted() {
    return withExperience(
      Departure.find({ deletedAt: { $ne: null } }).sort({ deletedAt: -1 })
    ).lean();
  },

  findById(id) {
    return withExperience(Departure.findOne({ _id: id })).lean();
  },

  // Sin relaciones: lo que necesitan las reglas del service antes de escribir
  findPlainById(id) {
    return Departure.findOne({ _id: id }).lean();
  },

  findBySlug(slug) {
    return withExperience(Departure.findOne({ slug })).lean();
  },

  findBySku(sku) {
    return withExperience(Departure.findOne({ sku })).lean();
  },

  findDeletedById(id) {
    return Departure.findOne({ _id: id, deletedAt: { $ne: null } }).lean();
  },

  // Las experiencias con alguna salida que cumple el filtro (sin las eliminadas): para los
  // filtros de experiencias por precio y fechas (experience.service.js)
  findExperienceIds(filter) {
    return Departure.distinct("experienceId", filter);
  },

  // De cada experiencia, su precio "desde" (el mínimo de sus salidas reservables) y su próxima
  // salida: la fecha y las plazas libres que le quedan. Una sola agregación para todas. Una agregación no pasa por el plugin de soft
  // delete: el $match filtra deletedAt a mano.
  summarizeReservable(experienceIds, now = new Date()) {
    return Departure.aggregate([
      { $match: { experienceId: { $in: experienceIds }, deletedAt: null, ...reservable(now) } },
      { $sort: { startAt: 1 } },
      {
        $group: {
          _id: "$experienceId",
          priceFrom: { $min: "$price" },
          nextDepartureAt: { $first: "$startAt" },
          nextDepartureSeatsLeft: { $first: { $subtract: ["$capacity", SEATS_TAKEN] } },
        },
      },
    ]);
  },

  exists(filter) {
    return Departure.exists(filter);
  },

  // Los ids de las salidas que cumplen el filtro (sin las eliminadas): el carrito pregunta así
  // cuáles de las suyas se ven en la tienda
  findIds(filter) {
    return Departure.distinct("_id", filter);
  },

  // Las salidas de una experiencia, también las eliminadas: solo lo que hace falta
  // para rehacer su slug
  findAllByExperience(experienceId) {
    return Departure.find({ experienceId })
      .select("startAt")
      .setOptions({ withDeleted: true })
      .lean();
  },

  // Un slug distinto por salida, en una sola operación. bulkWrite no pasa por los
  // plugins: solo cambian slug y updatedAt.
  updateSlugs(slugs) {
    return Departure.bulkWrite(
      slugs.map(({ _id, slug }) => ({ updateOne: { filter: { _id }, update: { $set: { slug } } } }))
    );
  },

  // El slug lleva el sufijo del _id, así que el service lo necesita antes de crear
  generateId() {
    return new mongoose.Types.ObjectId();
  },

  create(data) {
    return Departure.create(data);
  },

  updateById(id, data) {
    return Departure.findOneAndUpdate({ _id: id }, toUpdate(data), {
      returnDocument: "after",
      runValidators: true,
    }).lean();
  },

  softDeleteById(id, deletedAt) {
    return Departure.softDeleteById(id, deletedAt).lean();
  },

  restoreById(id, data) {
    return Departure.restoreById(id, data).lean();
  },

  // Solo para deshacer un alta que no ha llegado a usarse (su referencia se eliminó a la vez)
  deleteCreatedById(id) {
    return Departure.deleteOne({ _id: id });
  },

  /*
   * Las plazas de los pedidos. Son las ÚNICAS escrituras que tocan seatsHeld y seatsBooked, y cada
   * una es una sola escritura condicional: comprueba y cambia a la vez, así que dos pedidos a la vez
   * nunca dejan más plazas ocupadas que capacity ni plazas negativas (no hay find → validar → save).
   * Devuelven true si han cambiado la salida y false si la condición no se cumplía. Van dentro de la
   * transacción del pedido ({ session }).
   */

  // Apartar plazas para un pedido sin pagar: solo si la salida sigue reservable y caben
  async hold(departureId, seats, { session, now = new Date() } = {}) {
    const result = await Departure.updateOne(
      { _id: departureId, isActive: true, state: "scheduled", startAt: { $gt: now },
        $expr: { $lte: [{ $add: [SEATS_TAKEN, seats] }, "$capacity"] } },
      { $inc: { seatsHeld: seats } },
      { session }
    );
    return result.modifiedCount === 1;
  },

  // Pedido pagado: las plazas apartadas pasan a ser suyas
  async book(departureId, seats, { session } = {}) {
    const result = await Departure.updateOne(
      { _id: departureId, seatsHeld: { $gte: seats } },
      { $inc: { seatsHeld: -seats, seatsBooked: seats } },
      { session }
    );
    return result.modifiedCount === 1;
  },

  // Pedido caducado o cancelado: las plazas apartadas vuelven a la salida
  async release(departureId, seats, { session } = {}) {
    const result = await Departure.updateOne(
      { _id: departureId, seatsHeld: { $gte: seats } },
      { $inc: { seatsHeld: -seats } },
      { session }
    );
    return result.modifiedCount === 1;
  },

  // Un reembolso de plazas ya pagadas (servicio de pagos): vuelven a la salida
  async unbook(departureId, seats, { session } = {}) {
    const result = await Departure.updateOne(
      { _id: departureId, seatsBooked: { $gte: seats } },
      { $inc: { seatsBooked: -seats } },
      { session }
    );
    return result.modifiedCount === 1;
  },

  // Un pago que llega cuando el pedido ya caducó: sus plazas se soltaron, así que se reservan de
  // nuevo directamente, con la misma condición que hold
  async bookLate(departureId, seats, { session, now = new Date() } = {}) {
    const result = await Departure.updateOne(
      { _id: departureId, isActive: true, state: "scheduled", startAt: { $gt: now },
        $expr: { $lte: [{ $add: [SEATS_TAKEN, seats] }, "$capacity"] } },
      { $inc: { seatsBooked: seats } },
      { session }
    );
    return result.modifiedCount === 1;
  },
};
