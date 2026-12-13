import "dotenv/config";
import { rm } from "node:fs/promises";
import mongoose from "mongoose";
import { loadUploadsConfig } from "./config/uploads.js";
import { Bike } from "./models/bike.model.js";
import { Category } from "./models/category.model.js";
import { Departure } from "./models/departure.model.js";
import { Experience } from "./models/experience.model.js";
import { Host } from "./models/host.model.js";
import { Image } from "./models/image.model.js";
import { Location } from "./models/location.model.js";
import { Profile } from "./models/profile.model.js";
import { RevokedToken } from "./models/revokedToken.model.js";
import { Review } from "./models/review.model.js";
import { Role } from "./models/role.model.js";
import { Route } from "./models/route.model.js";
import { User } from "./models/user.model.js";
import { bikeService } from "./services/bike.service.js";
import { categoryService } from "./services/category.service.js";
import { departureService } from "./services/departure.service.js";
import { experienceService } from "./services/experience.service.js";
import { hostService } from "./services/host.service.js";
import { imageService } from "./services/image.service.js";
import { locationService } from "./services/location.service.js";
import { roleService } from "./services/role.service.js";
import { routeService } from "./services/route.service.js";
import { userService } from "./services/user.service.js";
import { SYSTEM_ACTOR } from "./utils/access.js";
import { buildSku } from "./utils/sku.js";
import { SeatReservation } from "./models/seatReservation.model.js";
import { PHOTOS, photoUrl } from "./data/photos.js";

// Contraseña de todos los usuarios del seed. Solo para desarrollo.
const DEV_PASSWORD = "routly-dev-1234";

const MODELS = [SeatReservation, Review, Image, Departure, Experience, Bike, Route, Location, Category, Host, Profile, RevokedToken, User, Role];

const ROLES = [
  { name: "admin", label: "Administrador", description: "Gestiona todo el panel", isSystem: true },
  { name: "host", label: "Anfitrión", description: "Organiza experiencias sobre las rutas", isSystem: true },
  { name: "rider", label: "Motorista", description: "Reserva experiencias y sigue rutas", isSystem: true },
];

// Cada usuario nace con su perfil (userService.create): con estos datos, o vacío
const USERS = [
  { key: "admin", name: "Admin Routly", email: "admin@routly.dev", role: "admin" },
  {
    key: "lucia",
    name: "Lucía Ferrer",
    email: "lucia@routly.dev",
    role: "host",
    profile: { city: "Palma", experienceLevel: "expert", phone: "+34600111222" },
  },
  {
    key: "pablo",
    name: "Pablo Ortega",
    email: "pablo@routly.dev",
    role: "host",
    profile: { city: "Huesca", experienceLevel: "advanced" },
  },
  {
    key: "nuria",
    name: "Núria Vidal",
    email: "nuria@routly.dev",
    role: "host",
    profile: { city: "Barcelona", experienceLevel: "expert" },
  },
  // Sin rol: el service le asigna rider
  {
    key: "marta",
    name: "Marta Gil",
    email: "marta@routly.dev",
    profile: {
      bio: "Empecé hace dos años y ya no paro de buscar puertos.",
      city: "Logroño",
      birthDate: new Date("1994-03-12T00:00:00.000Z"),
      experienceLevel: "intermediate",
      emergencyContact: { name: "Jorge Gil", phone: "+34600333444" },
    },
  },
];

const HOSTS = [
  {
    user: "lucia",
    photo: "valldemossa-valle",
    name: "Lucía Ferrer",
    biography: "Guía en Mallorca desde 2015. Conoce cada curva de la Serra de Tramuntana.",
  },
  {
    user: "pablo",
    photo: "pirineo-cumbres",
    name: "Pablo Ortega",
    biography: "Instructor de conducción y viajero del Pirineo. Organiza salidas de varios días.",
  },
  {
    user: "nuria",
    photo: "tossa-acantilado",
    name: "Núria Vidal",
    biography: "Barcelonesa y motera desde los 18. Guía la Costa Brava y las bodegas de La Rioja.",
  },
];

const CATEGORIES = [
  { name: "Costa", photo: "tossa-acantilado", description: "Rutas junto al mar" },
  { name: "Montaña", photo: "pirineo-aneto", description: "Carreteras de sierra y alta montaña" },
  { name: "Puertos", photo: "sa-calobra", description: "Subidas a puertos de montaña" },
  { name: "Viñedos", photo: "rioja-vinedos-aire", description: "Recorridos tranquilos entre bodegas y viñas" },
];

const LOCATIONS = [
  { city: "Barcelona", photo: "barcelona-mar-bella", region: "Cataluña", latitude: 41.3874, longitude: 2.1686 },
  { city: "Huesca", photo: "huesca", region: "Aragón", latitude: 42.1401, longitude: -0.4089 },
  { city: "Lleida", photo: "lleida-seu-vella", region: "Cataluña", latitude: 41.6176, longitude: 0.62 },
  { city: "Logroño", photo: "logrono-puente", region: "La Rioja", latitude: 42.4627, longitude: -2.445 },
  { city: "Haro", photo: "haro", region: "La Rioja", latitude: 42.5763, longitude: -2.8473 },
  { city: "Granada", photo: "alhambra", region: "Andalucía", latitude: 37.1773, longitude: -3.5986 },
  { city: "Palma", photo: "palma-catedral", region: "Islas Baleares", latitude: 39.5696, longitude: 2.6502 },
  { city: "Sóller", photo: "port-soller", region: "Islas Baleares", latitude: 39.7667, longitude: 2.715 },
  { city: "Panes", photo: "picos-europa", region: "Asturias", latitude: 43.3222, longitude: -4.5786 },
  { city: "Potes", photo: "potes", region: "Cantabria", latitude: 43.1541, longitude: -4.6229 },
];

// state: inactive o deleted, para que el panel tenga de todo desde el principio
const ROUTES = [
  {
    title: "Costa Brava Loop",
    description: "Ruta costera con vistas espectaculares al Mediterráneo",
    difficulty: "medium",
    distance: 180,
    duration: 4,
    category: "Costa",
    from: "Barcelona",
    to: "Barcelona",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Mataró", latitude: 41.5381, longitude: 2.4445 },
      { name: "Lloret de Mar", latitude: 41.6995, longitude: 2.8466 },
      { name: "Tossa de Mar", latitude: 41.7197, longitude: 2.932 },
      { name: "Sant Feliu de Guíxols", latitude: 41.7807, longitude: 3.0283 },
      { name: "Llagostera", latitude: 41.827, longitude: 2.893 },
    ],
    images: ["tossa-playa", "tossa-acantilado", "barcelona-atardecer"],
  },
  {
    title: "Pirineos Adventure",
    description: "Travesía por los puertos de montaña del Pirineo aragonés",
    difficulty: "hard",
    distance: 320,
    duration: 7,
    category: "Montaña",
    from: "Huesca",
    to: "Lleida",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Jaca", latitude: 42.57, longitude: -0.549 },
      { name: "Biescas", latitude: 42.626, longitude: -0.317 },
      { name: "Broto", latitude: 42.604, longitude: -0.123 },
      { name: "Aínsa", latitude: 42.418, longitude: 0.139 },
      { name: "Benabarre", latitude: 42.108, longitude: 0.482 },
    ],
    images: ["pirineo-cumbres", "carretera-guardarrail", "pirineo-aneto"],
  },
  {
    title: "Ruta del Vino",
    description: "Recorrido tranquilo por La Rioja entre viñedos",
    difficulty: "easy",
    distance: 90,
    duration: 2,
    category: "Viñedos",
    from: "Logroño",
    to: "Haro",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Fuenmayor", latitude: 42.4669, longitude: -2.5617 },
      { name: "Cenicero", latitude: 42.481, longitude: -2.643 },
      { name: "Briones", latitude: 42.5434, longitude: -2.7848 },
    ],
    images: ["rioja-vinedos-aire", "uvas"],
    state: "inactive",
  },
  {
    title: "Sierra Nevada Express",
    description: "Subida al puerto más alto de la península",
    difficulty: "hard",
    distance: 150,
    duration: 5,
    category: "Puertos",
    from: "Granada",
    to: "Granada",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Monachil", latitude: 37.1333, longitude: -3.537 },
      { name: "Pradollano", latitude: 37.0947, longitude: -3.3967 },
      { name: "Dúrcal", latitude: 36.9881, longitude: -3.5655 },
      { name: "Lanjarón", latitude: 36.9187, longitude: -3.4813 },
    ],
    images: ["sierra-nevada-prado", "veleta", "lanjaron"],
  },
  {
    title: "Caminos de Mallorca",
    description: "Ruta por la Serra de Tramuntana con curvas sin fin",
    difficulty: "medium",
    distance: 120,
    duration: 3,
    category: "Montaña",
    from: "Palma",
    to: "Sóller",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Andratx", latitude: 39.575, longitude: 2.42 },
      { name: "Estellencs", latitude: 39.653, longitude: 2.481 },
      { name: "Banyalbufar", latitude: 39.687, longitude: 2.513 },
      { name: "Valldemossa", latitude: 39.7105, longitude: 2.6224 },
      { name: "Deià", latitude: 39.748, longitude: 2.649 },
    ],
    images: ["sa-calobra", "valldemossa-pueblo", "port-soller"],
  },
  {
    title: "Desfiladero de La Hermida y Potes",
    description: "Carretera estrecha entre paredes de roca",
    difficulty: "medium",
    distance: 70,
    duration: 1.5,
    category: "Montaña",
    from: "Panes",
    to: "Potes",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "La Hermida", latitude: 43.256, longitude: -4.614 },
    ],
    images: ["picos-carretera", "potes"],
    state: "deleted",
  },
  {
    title: "Entre bodegas de La Rioja",
    description: "Carreteras tranquilas entre viñas, de Logroño a Haro, con parada en dos bodegas",
    difficulty: "easy",
    distance: 95,
    duration: 3,
    category: "Viñedos",
    from: "Logroño",
    to: "Haro",
    // Por dónde pasa, en orden: el mapa del detalle dibuja el recorrido por carretera
    waypoints: [
      { name: "Navarrete", latitude: 42.429, longitude: -2.562 },
      { name: "Cenicero", latitude: 42.481, longitude: -2.643 },
      { name: "San Asensio", latitude: 42.497, longitude: -2.748 },
      { name: "Briones", latitude: 42.5434, longitude: -2.7848 },
    ],
    images: ["rioja-bodega", "logrono-calle"],
  },
];

// El garaje: guide marca la moto con la que guía en su experiencia. La primera de cada uno es
// la principal; la CB500X de Pablo es privada (solo la ven él y el admin)
const BIKES = [
  {
    key: "gs",
    user: "lucia",
    brand: "BMW",
    model: "R 1250 GS",
    version: "Adventure",
    type: "adventure",
    year: 2022,
    cc: 1254,
    hp: 136,
    torque: 143,
    weight: 268,
    seatHeight: 890,
    km: 38500,
    color: "Triple Black",
    nickname: "La Tramuntana",
    modifications: [
      { type: "exhaust", title: "Akrapovič Slip-On", date: "2023-03-14" },
      { type: "luggage", title: "Maletas de aluminio", description: "Dos laterales y top case, para las salidas de varios días." },
      { type: "lighting", title: "Faros auxiliares LED" },
    ],
    photos: ["gs-1250-casco", "gs-1250"],
  },
  {
    key: "africa",
    user: "pablo",
    brand: "Honda",
    model: "CRF1100L Africa Twin",
    type: "adventure",
    year: 2021,
    cc: 1084,
    hp: 102,
    torque: 105,
    weight: 226,
    seatHeight: 850,
    km: 52000,
    color: "Tricolor",
    modifications: [
      { type: "suspension", title: "Suspensión regulable", date: "2022-06-01" },
      { type: "tyres", title: "Neumáticos mixtos", description: "Para los tramos de pista del Pirineo." },
      { type: "ergonomics", title: "Manillar elevado" },
    ],
    photos: ["africa-twin", "africa-twin-dct"],
  },
  {
    key: "cb500x",
    user: "pablo",
    brand: "Honda",
    model: "CB500X",
    type: "trail",
    year: 2019,
    cc: 471,
    hp: 47,
    km: 31000,
    isPublic: false,
    photos: ["cb500x"],
  },
  {
    key: "mt07",
    user: "marta",
    brand: "Yamaha",
    model: "MT-07",
    version: "35 kW",
    type: "naked",
    year: 2021,
    cc: 689,
    hp: 47,
    weight: 184,
    km: 14200,
    modifications: [{ type: "ergonomics", title: "Cúpula alta" }],
    photos: ["mt-07"],
  },
];

const EXPERIENCES = [
  {
    key: "tramuntana",
    photos: ["sa-calobra", "valldemossa-valle", "mallorca-moto", "port-soller"],
    host: "lucia",
    guide: "gs",
    route: "Caminos de Mallorca",
    title: "Tramuntana al amanecer",
    description: "Salida temprana por la Serra de Tramuntana, con desayuno en Sóller.",
    meetingPoint: "Plaça d'Espanya, Palma",
    duration: 5,
    minParticipants: 2,
    maxParticipants: 8,
  },
  {
    key: "pirineos",
    photos: ["pirineo-aneto", "carretera-guardarrail", "nuria-valle", "pirineo-cumbres"],
    host: "pablo",
    guide: "africa",
    route: "Pirineos Adventure",
    title: "Travesía de los Pirineos",
    description: "Un día entero de puertos de montaña con paradas para comer y fotos.",
    meetingPoint: "Estación de Huesca",
    duration: 9,
    minParticipants: 3,
    maxParticipants: 10,
  },
  // Más experiencias para el Shop de la web pública: repartidas entre anfitriones, categorías,
  // idiomas, precios y fechas, para ver los filtros, el orden y la paginación con datos
  {
    key: "costa-amanecer",
    photos: ["tossa-playa", "tossa-acantilado", "barcelona-atardecer", "barcelona-mar-bella"],
    host: "nuria",
    route: "Costa Brava Loop",
    title: "Costa Brava al amanecer",
    description: "Salimos de Barcelona con la primera luz y desayunamos frente al mar en Tossa.",
    meetingPoint: "Port Olímpic, Barcelona",
    duration: 4,
    minParticipants: 2,
    maxParticipants: 8,
  },
  {
    key: "calas-costa-brava",
    photos: ["tossa-acantilado", "tossa-playa", "barcelona-mar-bella", "barcelona-atardecer"],
    host: "nuria",
    route: "Costa Brava Loop",
    title: "Les cales de la Costa Brava",
    description: "Ruta guiada en catalán por las calas más bonitas, con baño si el tiempo acompaña.",
    meetingPoint: "Plaça de Catalunya, Barcelona",
    language: "ca",
    duration: 6,
    minParticipants: 2,
    maxParticipants: 6,
  },
  {
    key: "costa-brava-english",
    photos: ["barcelona-atardecer", "tossa-playa", "tossa-acantilado", "barcelona-mar-bella"],
    host: "nuria",
    route: "Costa Brava Loop",
    title: "Costa Brava coastal ride",
    description: "A relaxed ride along the Mediterranean coast, guided in English.",
    meetingPoint: "Port Olímpic, Barcelona",
    language: "en",
    duration: 5,
    minParticipants: 2,
    maxParticipants: 10,
  },
  {
    key: "cumbres-sierra-nevada",
    photos: ["veleta", "sierra-nevada-prado", "sierra-nevada-siluetas", "alhambra"],
    host: "pablo",
    route: "Sierra Nevada Express",
    title: "Cumbres de Sierra Nevada",
    description: "La carretera asfaltada más alta de Europa, con curvas hasta casi los 2.500 metros.",
    meetingPoint: "Paseo del Salón, Granada",
    duration: 6,
    minParticipants: 3,
    maxParticipants: 8,
  },
  {
    // Sin salidas programadas: para el filtro hasDepartures y el detalle sin fechas
    key: "sierra-nevada-atardecer",
    photos: ["sierra-nevada-siluetas", "alhambra", "sierra-nevada-prado", "curvas-montana"],
    host: "pablo",
    route: "Sierra Nevada Express",
    title: "Sierra Nevada al atardecer",
    description: "Subida corta para ver la puesta de sol desde la sierra.",
    meetingPoint: "Paseo del Salón, Granada",
    duration: 4,
    minParticipants: 2,
    maxParticipants: 6,
  },
  {
    key: "pirineo-dos-dias",
    photos: ["pirineo-cumbres", "moto-pareja", "nuria-nieve", "carretera-guardarrail"],
    host: "pablo",
    guide: "africa",
    route: "Pirineos Adventure",
    title: "Pirineo en dos días",
    description: "Dos jornadas de puertos con noche en un hotel de montaña en el valle de Arán.",
    meetingPoint: "Estación de Huesca",
    duration: 16,
    minParticipants: 4,
    maxParticipants: 10,
  },
  {
    key: "cols-pyrenees",
    photos: ["gavarnie", "pirineo-aneto", "moto-puerto-alpino", "nuria-valle"],
    host: "pablo",
    route: "Pirineos Adventure",
    title: "Les cols des Pyrénées",
    description: "Une journée de cols mythiques des deux côtés de la frontière, guidée en français.",
    meetingPoint: "Estación de Huesca",
    language: "fr",
    duration: 8,
    minParticipants: 3,
    maxParticipants: 10,
  },
  {
    key: "calas-mallorca",
    photos: ["port-soller", "sa-calobra", "valldemossa-calle", "palma-catedral-2"],
    host: "lucia",
    route: "Caminos de Mallorca",
    title: "Calas de Mallorca en moto",
    description: "Carreteras secundarias hasta las calas del norte, con parada para comer en Deià.",
    meetingPoint: "Plaça d'Espanya, Palma",
    duration: 4,
    minParticipants: 2,
    maxParticipants: 6,
  },
  {
    key: "tramuntana-sunset",
    photos: ["valldemossa-pueblo", "sa-calobra", "mallorca-moto", "palma-catedral"],
    host: "lucia",
    guide: "gs",
    route: "Caminos de Mallorca",
    title: "Tramuntana sunset ride",
    description: "An evening ride through the Serra de Tramuntana, guided in English.",
    meetingPoint: "Plaça d'Espanya, Palma",
    language: "en",
    duration: 3,
    minParticipants: 2,
    maxParticipants: 8,
  },
  {
    key: "bodegas-rioja",
    photos: ["rioja-bodega", "rioja-vinedos-aire", "logrono-puente", "uvas"],
    host: "nuria",
    route: "Entre bodegas de La Rioja",
    title: "Bodegas y viñedos de La Rioja",
    description: "Ruta tranquila entre viñas con visita a dos bodegas. Sin alcohol para quien conduce.",
    meetingPoint: "Calle Laurel, Logroño",
    duration: 5,
    minParticipants: 2,
    maxParticipants: 10,
  },
];

// Las fechas se calculan desde hoy para que siempre sean futuras
const inDays = (days, hour) => {
  const date = new Date();
  date.setUTCDate(date.getUTCDate() + days);
  date.setUTCHours(hour, 0, 0, 0);
  return date;
};

const DEPARTURES = [
  { experience: "tramuntana", start: inDays(14, 6), hours: 5, capacity: 8, price: 89, booked: 5 },
  { experience: "tramuntana", start: inDays(28, 6), hours: 5, capacity: 6, price: 89, state: "cancelled" },
  { experience: "pirineos", start: inDays(21, 7), hours: 9, capacity: 10, price: 149.5 },
  { experience: "costa-amanecer", start: inDays(7, 6), hours: 4, capacity: 8, price: 65 },
  { experience: "costa-amanecer", start: inDays(35, 6), hours: 4, capacity: 8, price: 65 },
  { experience: "calas-costa-brava", start: inDays(12, 8), hours: 6, capacity: 6, price: 95 },
  { experience: "costa-brava-english", start: inDays(20, 8), hours: 5, capacity: 10, price: 110 },
  { experience: "costa-brava-english", start: inDays(50, 8), hours: 5, capacity: 10, price: 120 },
  { experience: "cumbres-sierra-nevada", start: inDays(18, 7), hours: 6, capacity: 8, price: 135 },
  { experience: "pirineo-dos-dias", start: inDays(30, 7), hours: 16, capacity: 10, price: 320 },
  { experience: "pirineo-dos-dias", start: inDays(60, 7), hours: 16, capacity: 10, price: 320, state: "cancelled" },
  { experience: "cols-pyrenees", start: inDays(25, 7), hours: 8, capacity: 10, price: 160 },
  // Completa: sale en el detalle, pero no cuenta para el precio "desde" ni deja reservar
  { experience: "calas-mallorca", start: inDays(5, 8), hours: 4, capacity: 6, price: 70, booked: 6 },
  { experience: "calas-mallorca", start: inDays(40, 8), hours: 4, capacity: 6, price: 75 },
  { experience: "tramuntana-sunset", start: inDays(9, 16), hours: 3, capacity: 8, price: 60 },
  { experience: "bodegas-rioja", start: inDays(15, 9), hours: 5, capacity: 10, price: 85 },
  { experience: "bodegas-rioja", start: inDays(45, 9), hours: 5, capacity: 10, price: 85 },
];

/**
 * Las plazas ya vendidas de ejemplo: una reserva de plazas confirmed (seat_reservations), con las
 * plazas sumadas a seatsBooked de cada salida, como la deja un pago de verdad, así check:integrity
 * cuadra. Los pedidos y las entradas son del servicio de pagos: la API no los crea (el seed de pagos
 * llega con la migración, fase 10). Se escribe con los modelos, como el resto de datos sin endpoint.
 */
async function seedPaidSeats(user, lines) {
  if (lines.length === 0) return;
  const now = new Date();
  const reservationLines = [];
  for (const { departure, experience, seats } of lines) {
    const host = await Host.findById(experience.hostId).lean();
    const unitPriceCents = Math.round(departure.price * 100);
    reservationLines.push({
      departureId: departure._id,
      experienceId: experience._id,
      hostUserId: host.userId,
      seats,
      unitPriceCents,
      subtotalCents: unitPriceCents * seats,
      experienceTitle: experience.title,
      experienceSlug: experience.slug,
      meetingPoint: experience.meetingPoint ?? null,
      departureSku: departure.sku,
      startAt: departure.startAt,
      endAt: departure.endAt,
    });
    await Departure.updateOne({ _id: departure._id }, { $inc: { seatsBooked: seats } });
  }
  await SeatReservation.create({
    orderId: new mongoose.Types.ObjectId(),
    userId: user._id,
    state: "confirmed",
    lines: reservationLines,
    totalCents: reservationLines.reduce((sum, line) => sum + line.subtotalCents, 0),
    totalItems: reservationLines.reduce((sum, line) => sum + line.seats, 0),
    expiresAt: now,
    confirmedAt: now,
  });
}

// Las fotos de un registro, por id de data/photos.js y en orden: la primera es la portada. El alt
// describe la foto (no "foto 1"): lo que se ve, en español
async function addPhotos(ownerType, ownerId, ids) {
  for (const id of ids) {
    await imageService.create({ ownerType, ownerId: String(ownerId), url: photoUrl(id, 1600), alt: PHOTOS[id].alt }, SYSTEM_ACTOR);
  }
}

try {
  await mongoose.connect(process.env.MONGODB_URI);
  console.log("Connected to MongoDB");

  // El seed reinicia los datos de desarrollo: aquí sí se borra físicamente
  for (const Model of MODELS) {
    await Model.deleteMany({}).setOptions({ withDeleted: true });
    await Model.syncIndexes();
  }
  console.log("Cleared all collections");
  // Las fotos de las opiniones que se acaban de borrar: sin su opinión ya no las usa nadie
  await rm(loadUploadsConfig().reviewsDir, { recursive: true, force: true });
  console.log("Cleared the review photos");

  const roles = {};
  for (const role of ROLES) roles[role.name] = await roleService.create(role);

  const users = {};
  for (const { key, role, ...user } of USERS) {
    users[key] = await userService.create(
      {
        ...user,
        password: DEV_PASSWORD,
        ...(role && { roleId: String(roles[role]._id) }),
      },
      SYSTEM_ACTOR
    );
  }

  const hosts = {};
  for (const { user, photo, ...host } of HOSTS) {
    hosts[user] = await hostService.create({ ...host, userId: String(users[user]._id) });
    // Sin cara de nadie (los anfitriones son ficticios): de portada, una foto de su zona
    await addPhotos("host", hosts[user]._id, [photo]);
  }

  // Una foto por categoría y por ubicación: las tarjetas de los carruseles de la web pública
  const categories = {};
  for (const { photo, ...category } of CATEGORIES) {
    categories[category.name] = await categoryService.create(category);
    await addPhotos("category", categories[category.name]._id, [photo]);
  }

  const locations = {};
  for (const { photo, ...location } of LOCATIONS) {
    locations[location.city] = await locationService.create(location);
    await addPhotos("location", locations[location.city]._id, [photo]);
  }

  const routes = {};
  for (const { category, from, to, images, state, ...route } of ROUTES) {
    const created = await routeService.create({
      ...route,
      categoryId: String(categories[category]._id),
      startLocationId: String(locations[from]._id),
      endLocationId: String(locations[to]._id),
    });
    routes[route.title] = created;

    // Las imágenes se añaden antes de eliminar, así la ruta de la papelera
    // también tiene las suyas (eliminadas con ella, en cascada)
    await addPhotos("route", created._id, images);

    if (state === "inactive") await routeService.setActive(created._id, false);
    if (state === "deleted") await routeService.remove(created._id);
  }

  // Los usuarios no llevan foto: son ficticios y no se les pone la cara de nadie (la web y el panel
  // enseñan el monograma con sus iniciales)

  const bikes = {};
  for (const { key, user, photos, ...bike } of BIKES) {
    bikes[key] = await bikeService.create({ ...bike, userId: String(users[user]._id) }, SYSTEM_ACTOR);
    // El modelo exacto de cada moto (Wikimedia Commons)
    await addPhotos("bike", bikes[key]._id, photos);
  }

  const experiences = {};
  for (const { key, host, route, guide, photos, ...experience } of EXPERIENCES) {
    experiences[key] = await experienceService.create({
      ...experience,
      hostId: String(hosts[host]._id),
      routeId: String(routes[route]._id),
      ...(guide && { guideBikeId: String(bikes[guide]._id) }),
    }, SYSTEM_ACTOR);

    // Cuatro fotos: la galería del detalle de la experiencia en la web pública
    await addPhotos("experience", experiences[key]._id, photos);
  }

  const bookedLines = [];
  for (const { experience, start, hours, booked, ...departure } of DEPARTURES) {
    const created = await departureService.create({
      ...departure,
      experienceId: String(experiences[experience]._id),
      startAt: start,
      endAt: new Date(start.getTime() + hours * 60 * 60 * 1000),
    }, SYSTEM_ACTOR);
    if (booked) bookedLines.push({ departure: created, experience: experiences[experience], seats: booked });
  }
  // Las plazas ya vendidas de ejemplo: las de un pedido pagado de Marta (sin Stripe: el seed no cobra)
  await seedPaidSeats(users.marta, bookedLines);

  for (const Model of MODELS) {
    const count = await Model.countDocuments().setOptions({ withDeleted: true });
    console.log(`  ${Model.collection.collectionName}: ${count}`);
  }
  console.log(`Seed completed. Password for every user: ${DEV_PASSWORD}`);

  process.exit(0);
} catch (error) {
  console.error("Seed error:", error.message);
  process.exit(1);
}
