import { distanceBucket, GRID_M, snapToGrid } from './geo.js';
import { normalizePhone } from '../modules/identity/identity.module.js';

const metres = (
  a: { lat: number; lng: number },
  b: { lat: number; lng: number },
) => {
  const R = 6_371_000;
  const dLat = ((b.lat - a.lat) * Math.PI) / 180;
  const dLng = ((b.lng - a.lng) * Math.PI) / 180;
  const h =
    Math.sin(dLat / 2) ** 2 +
    Math.cos((a.lat * Math.PI) / 180) *
      Math.cos((b.lat * Math.PI) / 180) *
      Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
};

describe('snapToGrid', () => {
  it('moves a point to its cell centre, never more than one cell away', () => {
    const raw = { lat: 12.913371, lng: 77.648812 };
    const snapped = snapToGrid(raw);
    expect(snapped).not.toEqual(raw);
    expect(metres(raw, snapped)).toBeLessThan(GRID_M);
  });

  it('maps everyone in the same cell to the same point', () => {
    // Points well inside one cell (cells are ~0.0045° across).
    const centre = snapToGrid({ lat: 12.9131, lng: 77.6481 });
    const a = { lat: centre.lat + 0.001, lng: centre.lng - 0.001 };
    const b = { lat: centre.lat - 0.0015, lng: centre.lng + 0.0012 };
    expect(snapToGrid(a)).toEqual(centre);
    expect(snapToGrid(b)).toEqual(centre);
  });

  it('is stable: snapping twice changes nothing', () => {
    const once = snapToGrid({ lat: 12.97, lng: 77.59 });
    expect(snapToGrid(once)).toEqual(once);
  });
});

describe('distanceBucket', () => {
  it('rounds distances into coarse buckets', () => {
    expect(distanceBucket(0.3)).toBe('< 1 km');
    expect(distanceBucket(3.2)).toBe('~ 5 km');
    expect(distanceBucket(42)).toBe('10+ km');
  });
});

describe('normalizePhone', () => {
  it('normalises Indian mobile numbers to E.164', () => {
    expect(normalizePhone('98765 43210')).toBe('+919876543210');
    expect(normalizePhone('+91 98765-43210')).toBe('+919876543210');
    expect(normalizePhone('919876543210')).toBe('+919876543210');
  });

  it('rejects junk', () => {
    expect(normalizePhone('12345')).toBeNull();
    expect(normalizePhone('5876543210')).toBeNull();
  });
});
