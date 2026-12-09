import { ROLES } from "../models/role.model.js";
import { bookingRepository } from "../repositories/booking.repository.js";
import { experienceRepository } from "../repositories/experience.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { bookingListQuery } from "../schemas/order.schema.js";
import { findList } from "../utils/listQuery.js";

/*
 * Leer reservas. Se crean, se confirman y se sueltan con su pedido (services/order.service.js):
 * aquí solo se listan, para el rider (las suyas) y para el panel (el admin todas y el anfitrión
 * las de sus experiencias).
 */

// Lo que se enseña de una reserva: lo suyo y lo justo de su experiencia y su salida
function present(booking) {
  const { experience, departure, user, __v, ...rest } = booking;
  return {
    ...rest,
    experience: experience && { _id: experience._id, title: experience.title, slug: experience.slug },
    departure: departure && { _id: departure._id, slug: departure.slug, sku: departure.sku, startAt: departure.startAt, endAt: departure.endAt, state: departure.state },
    ...(user !== undefined && { user: user && { _id: user._id, name: user.name, email: user.email } }),
  };
}

export const bookingService = {
  /** Mis reservas, de la salida más próxima a la más lejana. */
  async mine(user) {
    const bookings = (await bookingRepository.findByUser(user.id)).map(present);
    const startOf = (booking) => new Date(booking.departure?.startAt ?? 0).getTime();
    return bookings.sort((a, b) => startOf(a) - startOf(b));
  },

  /** El listado del panel: el admin, todas; el anfitrión, las de sus experiencias. */
  async search(query, user) {
    let base = {};
    if (user.role === ROLES.HOST) {
      const host = await hostRepository.findDuplicateByUser(user.id);
      const experienceIds = host ? await experienceRepository.findIds({ hostId: host._id }) : [];
      base = { experienceId: { $in: experienceIds } };
    }
    const page = await findList(bookingRepository, await bookingListQuery.build(query, base));
    return { ...page, items: page.items.map(present) };
  },
};
