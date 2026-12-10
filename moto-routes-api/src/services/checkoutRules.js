import { ROLES } from "../models/role.model.js";
import { experienceRepository } from "../repositories/experience.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { conflict, createError, withCode } from "../utils/errors.js";

/*
 * Las reglas de pasar del carrito a plazas apartadas, y sus errores con code. Las comparten los
 * pedidos de la API (order.service.js, hasta que se muden al servicio de pagos en la fase 4) y las
 * reservas de plazas que pide pagos (reservation.service.js), para que digan exactamente lo mismo.
 */

export const cartEmpty = () => withCode(conflict("Cart is empty"), "CART_EMPTY");
export const ownExperience = () => withCode(createError("Hosts cannot book their own experiences", 403), "OWN_EXPERIENCE");
export const bookingExists = () => withCode(conflict("You already have a booking in this departure"), "BOOKING_ALREADY_EXISTS");

// Las líneas que no se pueden comprar, una por detalle: la web las señala en el carrito
export function cartNotReady(lines) {
  const error = withCode(conflict("Some departures in the cart cannot be booked"), "CART_NOT_READY");
  error.details = lines.map((line) => ({ field: `items.${line._id}`, message: line.status }));
  return error;
}

// El total ha cambiado desde que el rider lo vio (un precio nuevo): tiene que verlo antes de pagar
export function totalChanged(total) {
  const error = withCode(conflict("The cart total has changed"), "CART_TOTAL_CHANGED");
  error.details = [{ field: "expectedTotal", message: `the cart total is now ${total}` }];
  return error;
}

export function notEnoughSeats(line) {
  const error = withCode(conflict("Not enough seats left in this departure"), "NOT_ENOUGH_SEATS");
  error.details = [{ field: `items.${line._id}`, message: "not enough seats left" }];
  return error;
}

/** Un anfitrión no reserva en sus propias experiencias. user: { id, role }. */
export async function assertNotOwnExperiences(user, experienceIds) {
  if (user.role !== ROLES.HOST) return;
  const host = await hostRepository.findDuplicateByUser(user.id);
  if (!host) return;
  const own = await experienceRepository.findIds({ _id: { $in: experienceIds }, hostId: host._id });
  if (own.length > 0) throw ownExperience();
}
