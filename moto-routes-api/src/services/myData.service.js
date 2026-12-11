import { bikeRepository } from "../repositories/bike.repository.js";
import { cartItemRepository } from "../repositories/cartItem.repository.js";
import { cartRepository } from "../repositories/cart.repository.js";
import { hostRepository } from "../repositories/host.repository.js";
import { reviewRepository } from "../repositories/review.repository.js";
import { presentProfile } from "./profile.rules.js";
import { userService } from "./user.service.js";

/*
 * "Descargar mis datos" (RGPD, derecho de acceso): todo lo que la API guarda de un usuario, en un JSON.
 * Del documento, como en todas partes, el tipo y los 4 últimos: el número completo no sale ni aquí
 * (está cifrado y solo lo lee el servicio de pagos al comprar). Las compras y las entradas son del
 * servicio de pagos (/payments/orders/mine y sus entradas), no de la API.
 */
export const EXPORT_VERSION = 1;

const pick = (document, fields) => (document ? Object.fromEntries(fields.filter((field) => document[field] !== undefined).map((field) => [field, document[field]])) : null);

export const myDataService = {
  async export(userId, now = new Date()) {
    const user = await userService.getById(userId);
    const [bikes, host, reviews, cart] = await Promise.all([
      bikeRepository.findAll({ userId }),
      hostRepository.findAll({ userId }).then((hosts) => hosts[0] ?? null),
      reviewRepository.findAll({ userId }),
      cartRepository.findActiveByUser(userId),
    ]);
    const cartItems = cart ? await cartItemRepository.findByCart(cart._id) : [];

    return {
      exportVersion: EXPORT_VERSION,
      exportedAt: now.toISOString(),
      notes: {
        document: "Only the type and the last 4 characters are shown. The full number is stored encrypted and is only read to issue your tickets.",
        purchases: "Your purchases and tickets are kept by the payments service: /payments/orders/mine.",
      },
      user: {
        ...pick(user, ["_id", "name", "email", "slug", "status", "createdAt", "updatedAt"]),
        role: user.role?.name ?? null,
        photo: user.coverImage?.url ?? null,
      },
      profile: presentProfile(pick(user.profile, [
        "firstName", "lastName", "birthDate", "phone", "city", "nationality", "experienceLevel", "bio",
        "emergencyContact", "document", "license", "preferences", "privacy", "createdAt", "updatedAt",
      ])),
      bikes: bikes.map((bike) => pick(bike, ["_id", "brand", "model", "version", "type", "year", "cc", "color", "nickname", "license", "isPrimary", "isPublic", "status", "createdAt"])),
      host: pick(host, ["_id", "name", "slug", "biography", "status", "createdAt"]),
      reviews: reviews.map((review) => pick(review, ["_id", "targetType", "targetId", "rating", "title", "comment", "verified", "status", "createdAt"])),
      cart: cart
        ? { updatedAt: cart.updatedAt, items: cartItems.map((item) => ({ departureId: item.departureId?._id ?? item.departureId, quantity: item.quantity })) }
        : null,
    };
  },
};
