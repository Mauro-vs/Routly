import { Bike } from "../models/bike.model.js";
import { Booking } from "../models/booking.model.js";
import { Cart } from "../models/cart.model.js";
import { CartItem } from "../models/cartItem.model.js";
import { Category } from "../models/category.model.js";
import { Departure } from "../models/departure.model.js";
import { Experience } from "../models/experience.model.js";
import { Host } from "../models/host.model.js";
import { Image } from "../models/image.model.js";
import { IMAGE_OWNERS } from "../models/imageOwners.js";
import { Location } from "../models/location.model.js";
import { Order } from "../models/order.model.js";
import { API_ORDERS } from "../repositories/order.repository.js";
import { Payment } from "../models/payment.model.js";
import { Profile } from "../models/profile.model.js";
import { ROLES, Role } from "../models/role.model.js";
import { Route } from "../models/route.model.js";
import { STATUS } from "../models/status.js";
import { User } from "../models/user.model.js";
import { Review } from "../models/review.model.js";
import { SeatReservation } from "../models/seatReservation.model.js";
import { profileService } from "./profile.service.js";
import { ratingService } from "./rating.service.js";

/*
 * Comprobación de la integridad referencial de toda la base de datos (npm run check:integrity).
 *
 * MongoDB no tiene claves foráneas: la integridad la mantienen los services. Esto la verifica
 * desde fuera, por si algo se escribió sin pasar por ellos (un script, una edición a mano, un
 * proceso cortado a medias). Es una herramienta de mantenimiento, como el seed: lee y repara
 * directamente con los modelos, sin el filtro de eliminados. Nunca borra nada físicamente, salvo
 * las líneas del carrito huérfanas (el carrito no tiene papelera).
 */

const ALL = { withDeleted: true };

// Cada referencia: la colección hija, su campo y la colección padre
const REFERENCES = [
  { model: User, field: "roleId", parent: Role },
  { model: Host, field: "userId", parent: User },
  { model: Route, field: "categoryId", parent: Category },
  { model: Route, field: "startLocationId", parent: Location },
  { model: Route, field: "endLocationId", parent: Location },
  { model: Experience, field: "hostId", parent: Host },
  { model: Experience, field: "routeId", parent: Route },
  { model: Departure, field: "experienceId", parent: Experience },
  { model: Bike, field: "userId", parent: User },
  // Una opinión de un usuario eliminado deja de verse
  { model: Review, field: "userId", parent: User },
];

// Los padres de una lista de ids, también los eliminados, en un Map por id
async function parentsById(Parent, ids) {
  const parents = await Parent.find({ _id: { $in: ids } }).setOptions(ALL).lean();
  return new Map(parents.map((parent) => [String(parent._id), parent]));
}

const problem = (collection, id, detail, fix) => ({ collection, id: String(id), detail, fix });

/**
 * Devuelve la lista de problemas: { collection, id, detail, fix }. fix es una función que lo
 * repara, o null si hace falta una persona (se informa, no se toca).
 */
export async function checkIntegrity() {
  const problems = [];

  // 1. Documentos activos que apuntan a un padre inexistente o eliminado → se desactivan. Uno
  //    inactivo ya está contenido (no se ve en público): lo resuelve el admin restaurando el
  //    padre o eliminándolo
  for (const { model, field, parent } of REFERENCES) {
    const children = await model.find({ isActive: true }).lean();
    const parents = await parentsById(parent, children.map((child) => child[field]));
    for (const child of children) {
      const found = parents.get(String(child[field]));
      if (found && !found.deletedAt) continue;
      const state = found ? "a deleted" : "a missing";
      problems.push(
        problem(model.collection.collectionName, child._id, `${field} references ${state} ${parent.modelName}`,
          () => model.updateOne({ _id: child._id }, { status: STATUS.INACTIVE }))
      );
    }
  }

  // 1b. La moto del guía (opcional) de una experiencia activa o una salida futura programada:
  //     tiene que existir, estar activa, ser pública y ser del usuario del anfitrión → si no,
  //     se quita (la salida vuelve a la de su experiencia)
  const hosts = new Map((await Host.find({}).setOptions(ALL).lean()).map((host) => [String(host._id), host]));
  const experiences = new Map((await Experience.find({}).setOptions(ALL).lean()).map((exp) => [String(exp._id), exp]));
  const guided = [
    { model: Experience, filter: { isActive: true }, hostOf: (doc) => doc.hostId },
    {
      model: Departure,
      filter: { state: "scheduled", startAt: { $gt: new Date() } },
      hostOf: (doc) => experiences.get(String(doc.experienceId))?.hostId,
    },
  ];
  for (const { model, filter, hostOf } of guided) {
    const docs = await model.find({ ...filter, guideBikeId: { $ne: null } }).lean();
    const bikes = await parentsById(Bike, docs.map((doc) => doc.guideBikeId));
    for (const doc of docs) {
      const bike = bikes.get(String(doc.guideBikeId));
      const host = hosts.get(String(hostOf(doc)));
      let detail = null;
      if (!bike) detail = "guideBikeId references a missing Bike";
      else if (bike.deletedAt) detail = "guideBikeId references a deleted Bike";
      else if (!bike.isActive || !bike.isPublic) detail = "guideBikeId references an inactive or private Bike";
      else if (String(bike.userId) !== String(host?.userId)) detail = "guideBikeId references a bike of another user";
      if (!detail) continue;
      problems.push(
        problem(model.collection.collectionName, doc._id, detail,
          () => model.updateOne({ _id: doc._id }, { $unset: { guideBikeId: "" } }))
      );
    }
  }

  // 2. Imágenes vivas de un dueño inexistente o eliminado → a la papelera con él
  for (const image of await Image.find({}).lean()) {
    const owner = await IMAGE_OWNERS[image.ownerType].findById(image.ownerId).setOptions(ALL).lean();
    if (owner && !owner.deletedAt) continue;
    problems.push(
      problem("images", image._id, `ownerId references ${owner ? "a deleted" : "a missing"} ${image.ownerType}`,
        () => Image.updateOne({ _id: image._id }, { deletedAt: owner?.deletedAt ?? new Date() }))
    );
  }

  // 3. Perfiles: uno por usuario, con su mismo deletedAt
  const users = await User.find({}).setOptions(ALL).lean();
  const profiles = new Map((await Profile.find({}).lean()).map((profile) => [String(profile.userId), profile]));
  for (const user of users) {
    const profile = profiles.get(String(user._id));
    profiles.delete(String(user._id));
    if (!profile) {
      problems.push(problem("users", user._id, "user has no profile", () => profileService.createMissing()));
    } else if (String(profile.deletedAt) !== String(user.deletedAt)) {
      problems.push(
        problem("profiles", profile._id, "profile deletedAt differs from its user",
          () => Profile.updateOne({ _id: profile._id }, { deletedAt: user.deletedAt ?? null }))
      );
    }
  }
  // Los que quedan no tienen usuario
  for (const profile of profiles.values()) {
    if (profile.deletedAt) continue;
    problems.push(
      problem("profiles", profile._id, "userId references a missing User",
        () => Profile.updateOne({ _id: profile._id }, { deletedAt: new Date() }))
    );
  }

  // 4. Anfitriones vivos cuyo usuario ya no tiene el rol host → lo decide una persona
  const hostRole = await Role.findOne({ name: ROLES.HOST }).setOptions(ALL).lean();
  for (const host of await Host.find({}).lean()) {
    const user = users.find((candidate) => String(candidate._id) === String(host.userId));
    if (user && hostRole && String(user.roleId) !== String(hostRole._id)) {
      problems.push(problem("hosts", host._id, "userId references a user without the host role", null));
    }
  }

  // 5. Las notas guardadas (experiencias, anfitriones y rutas) tienen que cuadrar con las opiniones
  //    visibles → se recalculan
  for (const { kind, id, field, stored, expected } of await ratingService.findMismatches()) {
    const was = stored ? `${stored.average} (${stored.count})` : "missing";
    problems.push(
      problem(`${kind}s`, id, `${field} is ${was} but its reviews give ${expected.average} (${expected.count})`,
        () => ratingService[`recalculate${kind[0].toUpperCase()}${kind.slice(1)}`](id))
    );
  }

  // 6. Líneas del carrito huérfanas: su carrito o su salida ya no existen → se borran (el carrito
  //    no tiene papelera). Una salida eliminada con soft delete no es un problema: el carrito la
  //    enseña como no disponible
  const items = await CartItem.find({}).lean();
  const [carts, departures] = await Promise.all([
    parentsById(Cart, items.map((item) => item.cartId)),
    parentsById(Departure, items.map((item) => item.departureId)),
  ]);
  for (const item of items) {
    const detail = !carts.has(String(item.cartId))
      ? "cartId references a missing Cart"
      : !departures.has(String(item.departureId))
        ? "departureId references a missing Departure"
        : null;
    if (!detail) continue;
    problems.push(problem("cart_items", item._id, detail, () => CartItem.deleteOne({ _id: item._id })));
  }

  // 7. Las plazas de cada salida tienen que cuadrar con sus reservas → se recalculan:
  //    seatsBooked = las de sus reservas pagadas (confirmed y completed) y las de las reservas de
  //                  plazas de pagos confirmed o partially_released (menos las ya reembolsadas)
  //    seatsHeld   = las de sus reservas sin pagar (pending_payment) de pedidos que siguen pending y
  //                  las de las reservas de plazas de pagos held
  //    Las dos fuentes mientras convivan los pedidos de la API y los de pagos (hasta la fase 4)
  problems.push(...(await seatsProblems()));

  // 8. Cada pedido, con su pago y sus reservas en el estado que le toca → lo decide una persona
  problems.push(...(await orderProblems()));

  return problems;
}

async function seatsProblems() {
  const bookings = await Booking.find({ state: { $in: ["pending_payment", "confirmed", "completed"] } }).lean();
  const pendingOrders = new Set(
    (await Order.distinct("_id", { _id: { $in: bookings.map((booking) => booking.orderId) }, state: "pending", ...API_ORDERS })).map(String)
  );
  const expected = new Map();
  for (const booking of bookings) {
    const seats = expected.get(String(booking.departureId)) ?? { seatsBooked: 0, seatsHeld: 0 };
    if (booking.state !== "pending_payment") seats.seatsBooked += booking.seats;
    else if (pendingOrders.has(String(booking.orderId))) seats.seatsHeld += booking.seats;
    expected.set(String(booking.departureId), seats);
  }
  // Las plazas de los pedidos del servicio de pagos (seat_reservations)
  for (const reservation of await SeatReservation.find({ state: { $in: ["held", "confirmed", "partially_released"] } }).lean()) {
    for (const line of reservation.lines) {
      const seats = expected.get(String(line.departureId)) ?? { seatsBooked: 0, seatsHeld: 0 };
      if (reservation.state === "held") seats.seatsHeld += line.seats;
      else seats.seatsBooked += line.seats - (line.releasedSeats ?? 0);
      expected.set(String(line.departureId), seats);
    }
  }

  // Las salidas con alguna plaza ocupada y las que tienen reservas, también las eliminadas
  const departures = await Departure.find({
    $or: [{ seatsBooked: { $gt: 0 } }, { seatsHeld: { $gt: 0 } }, { _id: { $in: [...expected.keys()] } }],
  }).setOptions(ALL).lean();

  const problems = [];
  for (const departure of departures) {
    const want = expected.get(String(departure._id)) ?? { seatsBooked: 0, seatsHeld: 0 };
    const has = { seatsBooked: departure.seatsBooked ?? 0, seatsHeld: departure.seatsHeld ?? 0 };
    if (has.seatsBooked === want.seatsBooked && has.seatsHeld === want.seatsHeld) continue;
    problems.push(
      problem("departures", departure._id,
        `seats are ${has.seatsBooked} booked and ${has.seatsHeld} held but its bookings give ${want.seatsBooked} and ${want.seatsHeld}`,
        () => Departure.updateOne({ _id: departure._id }, want).setOptions(ALL))
    );
  }
  return problems;
}

// El pago y las reservas que le tocan a cada estado del pedido
const ORDER_RULES = {
  pending: { payment: ["pending", "processing", "failed"], bookings: ["pending_payment"] },
  paid: { payment: ["paid"], bookings: ["confirmed", "completed", "cancelled"] },
  expired: { payment: ["cancelled", "failed", "refunded"], bookings: ["expired"] },
  cancelled: { payment: ["cancelled", "failed", "refunded"], bookings: ["cancelled"] },
};

async function orderProblems() {
  // Solo los de la API: los del servicio de pagos (con stockState) los revisa pagos (FASE 4: quitar)
  const orders = await Order.find(API_ORDERS).lean();
  const ids = orders.map((order) => order._id);
  const payments = new Map((await Payment.find({ orderId: { $in: ids } }).lean()).map((payment) => [String(payment.orderId), payment]));
  const bookingsByOrder = new Map();
  for (const booking of await Booking.find({ orderId: { $in: ids } }).lean()) {
    const list = bookingsByOrder.get(String(booking.orderId)) ?? [];
    list.push(booking);
    bookingsByOrder.set(String(booking.orderId), list);
  }

  const problems = [];
  for (const order of orders) {
    const rules = ORDER_RULES[order.state];
    const payment = payments.get(String(order._id));
    const bookings = bookingsByOrder.get(String(order._id)) ?? [];
    let detail = null;
    if (!payment) detail = "order has no payment";
    else if (!rules.payment.includes(payment.state)) detail = `${order.state} order has a ${payment.state} payment`;
    else if (bookings.length === 0) detail = "order has no bookings";
    else {
      const wrong = bookings.find((booking) => !rules.bookings.includes(booking.state));
      if (wrong) detail = `${order.state} order has a ${wrong.state} booking`;
    }
    if (detail) problems.push(problem("orders", order._id, detail, null));
  }
  return problems;
}

/** Repara los problemas que tienen fix (en orden) y devuelve cuántos ha reparado. */
export async function fixIntegrity(problems) {
  let fixed = 0;
  for (const { fix } of problems) {
    if (!fix) continue;
    await fix();
    fixed++;
  }
  return fixed;
}
