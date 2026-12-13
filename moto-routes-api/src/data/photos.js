// Las fotos del seed: fotos reales de los sitios por donde pasa cada ruta y de las motos de los guías.
// Se enlazan a la CDN de su fuente (no se suben al repositorio) y cada una guarda su crédito.
//
// - Unsplash (licencia Unsplash: uso libre, también comercial; el crédito no es obligatorio pero se
//   da). `base` es la URL de images.unsplash.com sin parámetros: el tamaño se pide con imgix (w, q...).
// - Wikimedia Commons (CC BY, CC BY-SA o dominio público): `file` es el nombre del archivo en Commons
//   y la atribución es obligatoria (en la ficha de la moto, en la galería y en /creditos).
//
// `alt` describe lo que se ve en español. Las genéricas (`generic: true`) no enseñan el sitio de
// ninguna ruta: nunca van de portada y su alt no nombra un sitio que no es.
//
// Comprobadas el 13-dic-2026. Para cambiar una, mira "Fotos del seed" en el README.

const UNSPLASH_LICENSE = { license: "Licencia Unsplash", licenseUrl: "https://unsplash.com/license" };
const CC_BY_SA_4 = { license: "CC BY-SA 4.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/4.0/" };
const CC_BY_SA_3 = { license: "CC BY-SA 3.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/3.0/" };
const CC_BY_SA_2 = { license: "CC BY-SA 2.0", licenseUrl: "https://creativecommons.org/licenses/by-sa/2.0/" };
const CC_BY_3 = { license: "CC BY 3.0", licenseUrl: "https://creativecommons.org/licenses/by/3.0/" };
const CC0 = { license: "CC0 (dominio público)", licenseUrl: "https://creativecommons.org/publicdomain/zero/1.0/" };

/** Una foto de Unsplash: la página es unsplash.com/photos/<id>. */
const unsplash = (id, base, author, place, alt, extra = {}) => ({
  source: "unsplash",
  base: `https://images.unsplash.com/${base}`,
  author,
  authorUrl: null,
  page: `https://unsplash.com/photos/${id}`,
  ...UNSPLASH_LICENSE,
  place,
  alt,
  ...extra,
});

/** Una foto de Wikimedia Commons: la página es la del archivo. */
const wikimedia = (file, author, authorUrl, licence, place, alt) => ({
  source: "wikimedia",
  file,
  author,
  authorUrl,
  page: `https://commons.wikimedia.org/wiki/File:${encodeURIComponent(file.replaceAll(" ", "_"))}`,
  ...licence,
  place,
  alt,
});

const commonsUser = (name) => `https://commons.wikimedia.org/wiki/User:${name}`;

export const PHOTOS = Object.freeze({
  // Costa Brava y Barcelona
  "tossa-playa": unsplash("q68b1iDY3RQ", "photo-1676544340892-4bcb79d0ef73", "Boris Hadjur", "Tossa de Mar",
    "Tossa de Mar desde el aire: la playa, las barcas y la muralla de la Vila Vella"),
  "tossa-acantilado": unsplash("ZuvvZgsJDp8", "photo-1543633550-001dc709647f", "Ashwin Vaswani", "Tossa de Mar",
    "Calas y acantilados de Tossa de Mar"),
  "barcelona-mar-bella": unsplash("KA0WMov_L1c", "photo-1471605137700-f8d6fecb6b2e", "Arol Viñolas", "Barcelona",
    "La playa de Nova Mar Bella, en Barcelona"),
  "barcelona-atardecer": unsplash("luWGGh91TLE", "photo-1475974580164-4edbe054c878", "Korney Violin", "Barcelona",
    "La costa de Barcelona al atardecer"),

  // Mallorca: Serra de Tramuntana
  "sa-calobra": unsplash("XW9z9x3aoM8", "photo-1504360018049-b4a46e46e50e", "Leonard von Bibra", "Sa Calobra, Mallorca",
    "Las curvas de la carretera de Sa Calobra desde el aire, al atardecer"),
  "valldemossa-pueblo": unsplash("c5daUuAQOPY", "photo-1749037247119-18c609a337a6", "Nick Andreas", "Valldemossa, Mallorca",
    "Valldemossa entre las montañas de la Tramuntana"),
  "valldemossa-valle": unsplash("lT21A2lB7AQ", "photo-1777809630843-2cad122794c4", "Mirko Hirsch", "Valldemossa, Mallorca",
    "Valldemossa en su valle verde"),
  "valldemossa-calle": unsplash("p_j5aOGpWLU", "photo-1719306264884-3b7caeeb852e", "Raymond Petrik", "Valldemossa, Mallorca",
    "Una calle empedrada de Valldemossa"),
  "port-soller": unsplash("4x9BFmS13p0", "photo-1544559288-84fed207c569", "Dennis van den Worm", "Port de Sóller, Mallorca",
    "El Port de Sóller desde el aire"),
  "mallorca-moto": unsplash("ZTbz71D9mR4", "photo-1617708139216-22e5a9171d7f", "Eugene Zhyvchik", "Mallorca",
    "Un motorista en una carretera de Mallorca"),
  "palma-catedral": unsplash("tnoqVXpppv4", "photo-1712734208373-84995b7beb62", "Florian Elbers", "Palma",
    "La catedral de Palma, La Seu"),
  "palma-catedral-2": unsplash("O0xdBP5yCqo", "photo-1566993850067-bb8df9c9807e", "Yves Alarie", "Palma",
    "Otra vista de la catedral de Palma"),

  // Pirineo
  "pirineo-cumbres": unsplash("a6Yxov2QgSw", "photo-1762452733360-f792629f8940", "Carles Rabada", "Pirineo",
    "Cumbres nevadas del Pirineo entre nubes"),
  "pirineo-aneto": unsplash("ofWglnUdJOc", "photo-1762452733353-491344c0c30b", "Carles Rabada", "Pirineo",
    "Un cordal del Pirineo con el Aneto al fondo"),
  gavarnie: unsplash("MO9Q2A3OE3s", "photo-1509113146530-5aa4a572ef7f", "Sam Bark", "Gavarnie, Pirineo francés",
    "El circo de Gavarnie, en el Pirineo francés"),
  "nuria-valle": unsplash("QVVKyJQOMIk", "photo-1647299842896-ddd2835230d9", "Dominyka Guceviciute", "Vall de Núria",
    "La Vall de Núria con niebla"),
  "nuria-nieve": unsplash("_SxFsaLAJmA", "photo-1676152056071-e3cdfd470746", "Lennie Ampaguey", "Vall de Núria",
    "La Vall de Núria nevada"),
  "carretera-guardarrail": unsplash("aMdY_qeOrm4", "photo-1764116696168-808cab73aee6", "Alex Caza", "Irún",
    "Una carretera de montaña con curvas y guardarraíl"),

  // Sierra Nevada y Granada
  "sierra-nevada-prado": unsplash("K9E7MKGAqFI", "photo-1453345428641-ae8c7330e410", "Ashim D'Silva", "Sierra Nevada",
    "Prados de Sierra Nevada"),
  "sierra-nevada-siluetas": unsplash("dz13bWlcnfM", "photo-1563360808-a0bdf4450651", "Bence Biczó", "Sierra Nevada",
    "Las siluetas de Sierra Nevada al atardecer"),
  alhambra: unsplash("6hZmAOWuo88", "photo-1759431771998-6293fa513ac5", "David Vives", "Granada",
    "La Alhambra de Granada con Sierra Nevada detrás"),
  veleta: wikimedia("Virgen de la Nieves y Veleta.JPG", "Jebulon", commonsUser("Jebulon"), CC_BY_SA_3, "Sierra Nevada",
    "La Virgen de las Nieves junto a la carretera, con el pico Veleta"),

  // La Rioja
  "rioja-bodega": unsplash("sVWA1zvMD3E", "photo-1660903293997-efd8ee1abf9a", "Mario La Pergola", "La Rioja",
    "Una bodega en lo alto de un cerro entre viñedos"),
  "rioja-vinedos-aire": unsplash("9AZfuuVVZhk", "photo-1699802205090-316dbd9fab80", "Unai Cruz", "La Rioja",
    "Viñedos de La Rioja desde el aire"),
  "logrono-puente": unsplash("ayQ2qCnTmN0", "photo-1755772469626-6459ba1c28a1", "Alba Calbetó", "Logroño",
    "Las torres de la concatedral de Logroño detrás del puente"),
  "logrono-calle": unsplash("IYjq-4ECd2U", "photo-1723153764917-d7f8ff37db43", "Nick Reijrink", "Logroño",
    "Una calle de Logroño con los montes al fondo"),
  uvas: unsplash("iXrfu3i4eOM", "photo-1515780304575-29b36819b53f", "Nacho Domínguez Argenta", "Manzanares",
    "Racimos de uva en la vendimia", { generic: true }),

  // Cantabria, Lleida y genéricas de moto
  "picos-europa": unsplash("CgFTVP6FQys", "photo-1540243914551-b339d1bf4385", "Pau Casals", "Picos de Europa",
    "Los Picos de Europa"),
  "moto-puerto-alpino": unsplash("ePJFqZJN6dA", "photo-1686170017528-37a086f1dd55", "Patrick Robert Doyle", "Susten, Suiza",
    "Un motorista en un puerto de montaña", { generic: true }),
  "moto-pareja": unsplash("3L1tHL-7sS8", "photo-1602342703730-2e68c2fccbce", "Yury Kirillov", "Bovec, Eslovenia",
    "Una pareja en moto por una carretera de montaña", { generic: true }),
  "curvas-montana": unsplash("P6XWhXZVcEU", "photo-1759061002379-acde61d0b763", "Tobias Pfeifer", "Tenerife",
    "Una carretera de curvas entre montañas", { generic: true }),
  "lleida-seu-vella": wikimedia("Seu Vella Lleida Catalunya (110756149).jpeg", "Dora (500px)", "https://500px.com/dora-",
    CC_BY_SA_3, "Lleida", "La Seu Vella de Lleida"),

  // Destinos que faltaban
  huesca: wikimedia("Vista de Huesca y el Gratal desde la ermita de Nuestra señora de Salas. - panoramio.jpg", "McBodes",
    "https://web.archive.org/web/20161026164913/http://www.panoramio.com/user/6118176?with_photo_id=71132831",
    CC_BY_3, "Huesca", "Huesca con la sierra del Gratal detrás"),
  haro: wikimedia("Haro - Vista desde La Atalaya 1.jpg", "Zarateman", commonsUser("Zarateman"), CC0, "Haro",
    "Haro desde La Atalaya"),
  potes: wikimedia("PotesCentroHistoricoyRio.jpg", "Dbascones", null, CC_BY_SA_4, "Potes",
    "El casco histórico de Potes junto al río"),
  lanjaron: wikimedia("Lanjarón (26654465772).jpg", "Neil Thompson", "https://www.flickr.com/people/39052554@N00",
    CC_BY_SA_2, "Lanjarón", "Lanjarón, en la falda de Sierra Nevada"),
  "picos-carretera": wikimedia("Northern Spain (20415829759).jpg", "karstensfotos", "https://www.flickr.com/people/53804656@N02",
    CC_BY_SA_2, "Picos de Europa", "Una carretera entre los Picos de Europa"),

  // Las motos del seed: el modelo exacto
  "gs-1250": wikimedia("BMW R 1250 GS (1).jpg", "Cjp24", commonsUser("Cjp24"), CC_BY_SA_4, null,
    "Una BMW R 1250 GS en carretera"),
  "gs-1250-casco": wikimedia("BMW R 1250 GS and helmet.jpg", "Cjp24", commonsUser("Cjp24"), CC_BY_SA_4, null,
    "Una BMW R 1250 GS con top case y un casco"),
  "africa-twin": wikimedia("2022 Honda CRF1100L Africa Twin in Pearl Glare White Tricolor, front right.jpg", "Mr.choppers",
    commonsUser("Mr.choppers"), CC_BY_SA_4, null, "Una Honda CRF1100L Africa Twin tricolor"),
  "africa-twin-dct": wikimedia("2025 Honda CRF1100L Africa Twin DCT.jpg", "Chanokchon", commonsUser("Chanokchon"), CC_BY_SA_4, null,
    "Una Honda CRF1100L Africa Twin DCT"),
  cb500x: wikimedia("Honda CB500X 2024-05-23.jpg", "Wikisympathisant", commonsUser("Wikisympathisant"), CC_BY_SA_4, null,
    "Una Honda CB500X"),
  "mt-07": wikimedia("2021 Black Yamaha MT-07.jpg", "PackMecEng", commonsUser("PackMecEng"), CC_BY_SA_4, null,
    "Una Yamaha MT-07 negra"),
});

/** La foto fija del hero del Home (no es del seed): las curvas de Sa Calobra. */
export const HOME_HERO = "sa-calobra";

/** La URL de una foto a un ancho, en píxeles. */
export function photoUrl(id, width) {
  const photo = PHOTOS[id];
  if (!photo) throw new Error(`Unknown photo: ${id}`);
  if (photo.source === "unsplash") return `${photo.base}?w=${width}&q=75&fm=jpg&fit=crop&auto=format`;
  return `https://commons.wikimedia.org/wiki/Special:FilePath/${encodeURIComponent(photo.file)}?width=${width}`;
}
