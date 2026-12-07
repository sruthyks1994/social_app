/** Location privacy helpers shared by profile, discovery and activity. */

export type Geo = { lat: number; lng: number };

/** ~500 m grid. Every stored person position is the centre of its grid cell. */
export const GRID_M = 500;
const M_PER_DEG_LAT = 111_320;

export function snapToGrid({ lat, lng }: Geo): Geo {
  const dLat = GRID_M / M_PER_DEG_LAT;
  const snappedLat = (Math.floor(lat / dLat) + 0.5) * dLat;
  // Longitude cell width comes from the *cell's* latitude, not the point's, so everyone in a cell
  // lands on the same centre and snapping is idempotent (no information leaks from the input).
  const dLng =
    GRID_M / (M_PER_DEG_LAT * Math.cos((snappedLat * Math.PI) / 180));
  const snappedLng = (Math.floor(lng / dLng) + 0.5) * dLng;
  return { lat: round6(snappedLat), lng: round6(snappedLng) };
}

/** Bucketed so exact positions can't be triangulated from repeated queries. */
export function distanceBucket(km: number): string {
  if (km < 1) return '< 1 km';
  if (km < 2) return '< 2 km';
  if (km < 5) return '~ 5 km';
  if (km < 10) return '~ 10 km';
  return '10+ km';
}

export function round6(n: number) {
  return Math.round(n * 1e6) / 1e6;
}

/** Default position until a user shares one: HSR Layout, Bengaluru (already a grid centre after snapping). */
export const DEFAULT_GEO: Geo = snapToGrid({ lat: 12.9121, lng: 77.6446 });
