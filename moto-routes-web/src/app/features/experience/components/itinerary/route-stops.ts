import { ShopRoute } from '../../../../core/api/shop.models';

export interface RouteStop {
  name: string;
  kind: 'start' | 'waypoint' | 'end';
  /** A cuántos km de la salida; null si no se sabe dónde está algún punto */
  km: number | null;
}

interface Point {
  latitude?: number;
  longitude?: number;
}

/**
 * Las paradas de una ruta con su kilómetro. La API da los km totales y las coordenadas de cada punto,
 * no los km de cada uno: se reparte el total según la distancia en línea recta entre puntos seguidos.
 * Es una aproximación, y por eso los de en medio se redondean a 5.
 */
export function routeStops(route: ShopRoute): RouteStop[] {
  const { startLocation: start, endLocation: end, distance } = route;
  const waypoints = (route.waypoints ?? []).filter((point) => point.name);
  if (!start || !end || waypoints.length === 0) return [];

  const points = [start, ...waypoints, end];
  const legs = points.slice(1).map((point, index) => straight(points[index]!, point));
  const total = legs.reduce<number | null>((sum, leg) => (sum === null || leg === null ? null : sum + leg), 0);
  let done = 0;
  return points.map((point, index) => {
    done += index > 0 ? (legs[index - 1] ?? 0) : 0;
    const last = index === points.length - 1;
    const kind = index === 0 ? 'start' : last ? 'end' : 'waypoint';
    const km = kind === 'start' ? 0 : last ? distance : total ? Math.round((distance * done) / total / 5) * 5 : null;
    return { name: 'city' in point ? point.city : point.name!, kind, km };
  });
}

/** Los km en línea recta entre dos puntos (haversine) */
function straight(a: Point, b: Point): number | null {
  if (a.latitude === undefined || a.longitude === undefined || b.latitude === undefined || b.longitude === undefined) return null;
  const rad = (degrees: number) => (degrees * Math.PI) / 180;
  const h =
    Math.sin(rad(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(rad(a.latitude)) * Math.cos(rad(b.latitude)) * Math.sin(rad(b.longitude - a.longitude) / 2) ** 2;
  return 2 * 6371 * Math.asin(Math.sqrt(h));
}
