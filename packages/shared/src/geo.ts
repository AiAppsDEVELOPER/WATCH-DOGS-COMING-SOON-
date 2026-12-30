// Apex Watch Dogs v2 — distance and geofence checks (same math on phone and server).

export interface LatLng {
  lat: number;
  lng: number;
}

export type Geofence =
  | { type: 'circle'; lat: number; lng: number; radiusM: number }
  | { type: 'polygon'; points: LatLng[] };

const R = 6_371_000; // Earth radius in meters
const rad = (d: number) => (d * Math.PI) / 180;

/** Meters between two points (haversine). */
export function distanceM(a: LatLng, b: LatLng): number {
  const dLat = rad(b.lat - a.lat);
  const dLng = rad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.min(1, Math.sqrt(h)));
}

function inPolygon(p: LatLng, poly: LatLng[]): boolean {
  let inside = false;
  for (let i = 0, j = poly.length - 1; i < poly.length; j = i++) {
    const a = poly[i]!;
    const b = poly[j]!;
    const crosses = a.lat > p.lat !== b.lat > p.lat && p.lng < ((b.lng - a.lng) * (p.lat - a.lat)) / (b.lat - a.lat) + a.lng;
    if (crosses) inside = !inside;
  }
  return inside;
}

/**
 * True when the point is on the property. accuracyM gives the officer the benefit of the doubt:
 * a fix whose accuracy circle touches the property counts as on it.
 */
export function isInsideGeofence(p: LatLng, fence: Geofence, accuracyM = 0): boolean {
  if (fence.type === 'circle') {
    return distanceM(p, fence) <= fence.radiusM + Math.max(0, accuracyM);
  }
  if (fence.points.length < 3) return false;
  if (inPolygon(p, fence.points)) return true;
  if (accuracyM <= 0) return false;
  // near an edge: check the distance to every corner as a cheap, safe approximation
  return fence.points.some((pt) => distanceM(p, pt) <= accuracyM);
}

/** Meters per second needed to get from a to b in the given time (catches impossible jumps). */
export function speedMps(a: LatLng & { atMs: number }, b: LatLng & { atMs: number }): number {
  const secs = Math.abs(b.atMs - a.atMs) / 1000;
  if (secs === 0) return Infinity;
  return distanceM(a, b) / secs;
}
