import { CART_CURRENCY, CART_LIMITS } from "../models/cart.model.js";
import { cartRepository } from "../repositories/cart.repository.js";
import { cartItemRepository } from "../repositories/cartItem.repository.js";
import { departureRepository } from "../repositories/departure.repository.js";
import { conflict, fieldError, notFound, withCode } from "../utils/errors.js";
import { seatsLeftOf } from "./departure.service.js";
import { imageService } from "./image.service.js";
import { PUBLIC, scopeFilter } from "./visibility.js";

/*
 * El carrito (/api/cart), siempre con sesión. Es la única pieza con reglas del carrito: los
 * repositorios solo consultan y el controller solo responde.
 *
 * En Routly se compran plazas en salidas guiadas: el producto es la experiencia y la variante
 * (departureId) es la salida, con su precio por persona y sus plazas libres (el stock). El carrito
 * no aparta plazas: solo las reservas tocarán seatsBooked. Por eso el precio y el stock se vuelven
 * a mirar cada vez que se lee el carrito (recalculate).
 *
 * Toda operación devuelve el carrito entero ya recalculado: la web solo sustituye lo que tenía.
 */

// ---------- Errores (con code, para que la web los distinga sin leer el mensaje) ----------

const departureNotFound = () => withCode(notFound("Departure"), "DEPARTURE_NOT_FOUND");
const departureNotAvailable = () => withCode(conflict("Departure is not available"), "DEPARTURE_NOT_AVAILABLE");
const itemNotFound = () => withCode(notFound("Cart item"), "CART_ITEM_NOT_FOUND");
const cartFull = () => withCode(conflict(`Cart cannot have more than ${CART_LIMITS.itemsMax} departures`), "CART_FULL");

function notEnoughSeats(stock) {
  const error = withCode(conflict("Not enough seats left in this departure"), "NOT_ENOUGH_SEATS");
  error.details = [{ field: "quantity", message: `only ${stock} seats left` }];
  return error;
}

// ---------- Cálculos ----------

// En céntimos para no arrastrar errores de coma flotante (0.1 + 0.2)
const toCents = (euros) => Math.round(euros * 100);
const toEuros = (cents) => cents / 100;

// Las líneas que se pueden comprar: las que cuentan en los totales
const COUNTS = new Set(["ok", "price_changed"]);

/** Las plazas libres de una salida: las mismas que enseña la tienda (departure.service.js). */
const stock = (departure) => seatsLeftOf(departure);

/**
 * Si se pueden pedir esas plazas de esa salida ahora. Las reglas de "disponible" son las de la
 * tienda (shopService.departures): activa y visible (visible, de visibility.js), programada y que
 * todavía no ha empezado. Devuelve { ok, reason, stock }, con reason DEPARTURE_NOT_FOUND,
 * DEPARTURE_NOT_AVAILABLE o NOT_ENOUGH_SEATS.
 */
function available(departure, quantity, { visible, now = new Date() }) {
  if (!departure) return { ok: false, reason: "DEPARTURE_NOT_FOUND", stock: 0 };
  const seats = stock(departure);
  if (!visible || departure.state !== "scheduled" || new Date(departure.startAt) <= now) {
    return { ok: false, reason: "DEPARTURE_NOT_AVAILABLE", stock: seats };
  }
  if (quantity > seats) return { ok: false, reason: "NOT_ENOUGH_SEATS", stock: seats };
  return { ok: true, reason: null, stock: seats };
}

/** Suma price × quantity de las líneas que cuentan, en euros con dos decimales. */
function totals(items) {
  return toEuros(items.filter((item) => COUNTS.has(item.status)).reduce((sum, item) => sum + toCents(item.price) * item.quantity, 0));
}

/** Las plazas de las líneas que cuentan. */
function totalItems(items) {
  return items.filter((item) => COUNTS.has(item.status)).reduce((sum, item) => sum + item.quantity, 0);
}

// ---------- Ayudas ----------

// Cuáles de esas salidas se ven en la tienda (activas y con su experiencia visible)
async function visibleDepartures(ids) {
  if (ids.length === 0) return new Set();
  const visible = await departureRepository.findIds({ _id: { $in: ids }, ...(await scopeFilter("departure", PUBLIC)) });
  return new Set(visible.map(String));
}

// Lanza el error que toca si no se pueden pedir esas plazas
async function assertAvailable(departure, quantity) {
  const visible = (await visibleDepartures([departure._id])).size > 0;
  const result = available(departure, quantity, { visible });
  if (result.ok) return;
  if (result.reason === "NOT_ENOUGH_SEATS") throw notEnoughSeats(result.stock);
  throw departureNotAvailable();
}

// El tope de plazas por salida: añadir otra vez la misma salida suma, y la suma no puede pasarse
function assertQuantity(quantity) {
  if (quantity > CART_LIMITS.quantityMax) {
    throw fieldError("quantity", `quantity in the cart must be less than or equal to ${CART_LIMITS.quantityMax}`);
  }
}

// El carrito activo del usuario. Si no tiene, lo crea; si otra petición lo acaba de crear a la
// vez (choca con el índice único), lee ese
async function activeCartOrCreate(userId) {
  const cart = await cartRepository.findActiveByUser(userId);
  if (cart) return cart;
  try {
    return await cartRepository.create(userId);
  } catch (error) {
    if (error?.code !== 11000) throw error;
    return cartRepository.findActiveByUser(userId);
  }
}

// La línea de ese carrito, o 404 (la de otro usuario tampoco se encuentra: no se confirma que exista)
async function itemOf(userId, itemId) {
  const cart = await cartRepository.findActiveByUser(userId);
  const item = cart && (await cartItemRepository.findInCart(cart._id, itemId));
  if (!item) throw itemNotFound();
  return item;
}

// El carrito vacío: la misma forma que uno de verdad, sin crearlo
const emptyCart = () => ({ _id: null, items: [], totalItems: 0, total: 0, currency: CART_CURRENCY, updatedAt: null });

// Lo que se enseña de una línea: lo suyo, su subtotal, el stock, su estado y lo justo de su salida
// y de su experiencia para pintarla
function presentItem(item, { status, stock: seats, price, previousPrice }) {
  const { departure, experience } = item;
  return {
    _id: item._id,
    departureId: item.departureId,
    experienceId: item.experienceId,
    quantity: item.quantity,
    price,
    ...(previousPrice !== undefined && { previousPrice }),
    subtotal: toEuros(toCents(price) * item.quantity),
    stock: seats,
    status,
    departure: departure && { _id: departure._id, slug: departure.slug, sku: departure.sku, startAt: departure.startAt, endAt: departure.endAt },
    experience: experience && {
      _id: experience._id,
      slug: experience.slug,
      title: experience.title,
      coverImage: experience.coverImage ?? null,
      hostName: experience.host?.name ?? null,
    },
    createdAt: item.createdAt,
  };
}

// ---------- El service ----------

export const cartService = {
  available,
  stock,
  totals,
  totalItems,

  /**
   * Vuelve a mirar cada línea con su salida de ahora y le pone un estado (CART_ITEM_STATUSES):
   * si el precio ha cambiado, lo actualiza en la línea y lo avisa (previousPrice) esta vez; si
   * pide más plazas de las libres o la salida ya no se puede reservar, la marca y deja de contar.
   * Las líneas no se borran solas: el rider decide. Guarda los totales en el carrito.
   */
  async recalculate(cart) {
    const items = await cartItemRepository.findByCart(cart._id);
    const visible = await visibleDepartures(items.map((item) => item.departureId));
    const now = new Date();

    // La foto de portada de cada experiencia, como en las tarjetas del shop
    const experiences = await imageService.attachCovers("experience", items.map((item) => item.experience).filter(Boolean));
    const covers = new Map(experiences.map((experience) => [String(experience._id), experience.coverImage]));

    const priceChanges = [];
    const lines = items.map((item) => {
      const { departure } = item;
      const result = available(departure, item.quantity, { visible: visible.has(String(item.departureId)), now });
      let status = result.ok ? "ok" : result.reason === "NOT_ENOUGH_SEATS" ? "not_enough_seats" : "unavailable";
      let price = item.price;
      let previousPrice;
      // Una salida que ya no se puede reservar se queda con el precio que tenía
      if (status !== "unavailable" && departure.price !== item.price) {
        previousPrice = item.price;
        price = departure.price;
        priceChanges.push({ _id: item._id, price });
        if (status === "ok") status = "price_changed";
      }
      const experience = item.experience && { ...item.experience, coverImage: covers.get(String(item.experience._id)) };
      return presentItem({ ...item, experience }, { status, stock: result.stock, price, previousPrice });
    });

    await cartItemRepository.updatePrices(priceChanges);
    const saved = await cartRepository.saveTotals(cart._id, { totalItems: totalItems(lines), total: totals(lines) });
    return { _id: saved._id, items: lines, totalItems: saved.totalItems, total: saved.total, currency: saved.currency, updatedAt: saved.updatedAt };
  },

  /** El carrito del usuario ya recalculado; si no tiene, uno vacío (sin crearlo). */
  async find(user) {
    const cart = await cartRepository.findActiveByUser(user.id);
    return cart ? cartService.recalculate(cart) : emptyCart();
  },

  /**
   * Añade plazas de una salida. Si ya estaba en el carrito, suma. Comprueba el stock con la
   * cantidad final y copia el precio y la experiencia de la salida. El carrito se crea aquí, la
   * primera vez, y solo si la salida se puede añadir.
   */
  async addItem(user, { departureId, quantity }) {
    const departure = await departureRepository.findPlainById(departureId);
    if (!departure) throw departureNotFound();

    const current = await cartRepository.findActiveByUser(user.id);
    const existing = current && (await cartItemRepository.findByDeparture(current._id, departureId));
    const finalQuantity = (existing?.quantity ?? 0) + quantity;
    assertQuantity(finalQuantity);
    if (!existing && current && (await cartItemRepository.countByCart(current._id)) >= CART_LIMITS.itemsMax) {
      throw cartFull();
    }
    await assertAvailable(departure, finalQuantity);

    if (existing) {
      await cartItemRepository.updateById(existing._id, { quantity: finalQuantity, price: departure.price });
    } else {
      const cart = current ?? (await activeCartOrCreate(user.id));
      await cartItemRepository.create({
        cartId: cart._id,
        departureId,
        experienceId: departure.experienceId,
        quantity,
        price: departure.price,
      });
    }
    return cartService.find(user);
  },

  /** Cambia las plazas de una línea, comprobando el stock. */
  async updateItem(user, itemId, { quantity }) {
    const item = await itemOf(user.id, itemId);
    const departure = await departureRepository.findPlainById(item.departureId);
    if (!departure) throw departureNotAvailable();
    await assertAvailable(departure, quantity);
    await cartItemRepository.updateById(item._id, { quantity, price: departure.price });
    return cartService.find(user);
  },

  async removeItem(user, itemId) {
    const item = await itemOf(user.id, itemId);
    await cartItemRepository.deleteById(item._id);
    return cartService.find(user);
  },

  /** Vacía el carrito: borra sus líneas. El carrito se queda (vacío) para la próxima vez. */
  async clear(user) {
    const cart = await cartRepository.findActiveByUser(user.id);
    if (cart) await cartItemRepository.deleteByCart(cart._id);
    return cartService.find(user);
  },
};
