export type Coordinates = { latitude: number; longitude: number };

export function distanceKm(a: Coordinates, b: Coordinates): number {
  const radians = (n: number) => n * Math.PI / 180;
  const h = Math.sin(radians(b.latitude - a.latitude) / 2) ** 2 +
    Math.cos(radians(a.latitude)) * Math.cos(radians(b.latitude)) * Math.sin(radians(b.longitude - a.longitude) / 2) ** 2;
  return 6371 * 2 * Math.asin(Math.sqrt(Math.min(1, Math.max(0, h))));
}

export function clinicDistance(origin: Coordinates | null, clinic: { latitude: number | null; longitude: number | null } | null): number | null {
  if (!origin || clinic?.latitude == null || clinic.longitude == null) return null;
  if (![origin.latitude, origin.longitude, clinic.latitude, clinic.longitude].every(Number.isFinite)) return null;
  return distanceKm(origin, { latitude: clinic.latitude, longitude: clinic.longitude });
}
