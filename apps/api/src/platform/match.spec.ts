import { describe, expect, it } from 'vitest';

import { computeMatch, type MatchInterest, type MatchPlace } from './match.js';

const parent = (id: string, name: string): MatchInterest => ({
  id,
  name,
  kind: 'parent',
  parentId: null,
});
const sub = (id: string, name: string, parentId: string): MatchInterest => ({
  id,
  name,
  kind: 'sub',
  parentId,
});
const place = (id: string, name: string): MatchPlace => ({ id, name });

describe('computeMatch', () => {
  it('returns 0 when both sides empty', () => {
    expect(computeMatch([], [], [], []).matchPct).toBe(0);
  });

  it('scores exact parent overlap', () => {
    const a = [parent('p1', 'Food'), parent('p2', 'Music')];
    const b = [parent('p1', 'Food'), parent('p3', 'Sports')];
    const r = computeMatch(a, b, [], []);
    expect(r.matchPct).toBe(Math.round((100 * 1) / 3));
    expect(r.sharedInterests).toEqual(['Food']);
  });

  it('weights shared subs higher than parents', () => {
    const a = [sub('s1', 'Biryani', 'p1'), parent('p2', 'Music')];
    const b = [sub('s1', 'Biryani', 'p1')];
    const r = computeMatch(a, b, [], []);
    expect(r.sharedInterests).toContain('Biryani');
    expect(r.matchPct).toBe(Math.round((100 * 1.5) / (1.5 + 1.0)));
  });

  it('gives partial credit for same parent different subs', () => {
    const a = [sub('s1', 'Biryani', 'food')];
    const b = [sub('s2', 'Dosa', 'food')];
    const r = computeMatch(a, b, [], []);
    expect(r.matchPct).toBe(Math.round((100 * 0.4) / (1.5 + 1.5)));
  });

  it('includes shared places', () => {
    const a = [parent('p1', 'Food')];
    const b = [parent('p1', 'Food')];
    const placesA = [place('x', 'CTR'), place('y', 'Other')];
    const placesB = [place('x', 'CTR')];
    const r = computeMatch(a, b, placesA, placesB);
    expect(r.sharedPlaces).toEqual(['CTR']);
    expect(r.matchPct).toBeGreaterThan(50);
  });
});
