import mongoose from "mongoose";
import { Departure } from "../models/departure.model.js";
import { toUpdate } from "../utils/update.js";

// guideBikeId de la experiencia: la salida hereda su moto del guía
const withExperience = (query) => query.populate("experience", "title slug guideBikeId");

/**
 * Una salida reservable: activa, programada, que todavía no ha empezado y con alguna plaza libre.
 * La usan los filtros de experiencias por sus salidas y el precio "desde" (y la usarán las
 * reservas). La comparación de plazas va en $expr: es entre dos campos del mismo documento.
 */
export const reservable = (now = new Date()) => ({
  isActive: true,
  state: "scheduled",
  startAt: { $gte: now },
  $expr: { $lt: [{ $ifNull: ["$seatsBooked", 0] }, "$capacity"] },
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

  // De cada experiencia, su precio "desde" y su próxima fecha: el mínimo de sus salidas
  // reservables. Una sola agregación para todas. Una agregación no pasa por el plugin de soft
  // delete: el $match filtra deletedAt a mano.
  summarizeReservable(experienceIds, now = new Date()) {
    return Departure.aggregate([
      { $match: { experienceId: { $in: experienceIds }, deletedAt: null, ...reservable(now) } },
      { $group: { _id: "$experienceId", priceFrom: { $min: "$price" }, nextDepartureAt: { $min: "$startAt" } } },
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
};
