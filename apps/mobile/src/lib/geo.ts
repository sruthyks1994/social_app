import type { Geo, Vibe } from '@/types/models';

/** Great-circle distance in km. */
export function distanceKm(a: Geo, b: Geo) {
  const R = 6371;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h = Math.sin(dLat / 2) ** 2 + Math.cos((a.lat * Math.PI) / 180) * Math.cos((b.lat * Math.PI) / 180) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

/** Returns the vibe only while it hasn't expired. */
export function liveVibe(v: Vibe | undefined, now = Date.now()) {
  return v && new Date(v.expiresAt).getTime() > now ? v : undefined;
}

export function timeLeft(iso: string, now = Date.now()) {
  const mins = Math.max(0, Math.round((new Date(iso).getTime() - now) / 60_000));
  if (mins < 60) return `${mins}m left`;
  const h = Math.floor(mins / 60);
  return mins % 60 ? `${h}h ${mins % 60}m left` : `${h}h left`;
}

export function activeLabel(mins: number | undefined) {
  if (mins == null) return '';
  if (mins <= 1) return 'active now';
  if (mins < 60) return `active ${mins}m ago`;
  return `active ${Math.round(mins / 60)}h ago`;
}

/** Privacy radius drawn around people on the map — matches the server's snapping grid. */
export const FUZZ_RADIUS_M = 500;
