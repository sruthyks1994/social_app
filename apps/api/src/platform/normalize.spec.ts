import { describe, expect, it } from 'vitest';

import {
  interestNormalizedKey,
  normalizeKey,
  similarity,
  slugify,
} from './normalize.js';

describe('normalizeKey', () => {
  it('lowercases and strips punctuation', () => {
    expect(normalizeKey('Biriyani!!')).toBe('biriyani');
    expect(normalizeKey('  Filter   Coffee ')).toBe('filter coffee');
  });

  it('strips diacritics', () => {
    expect(normalizeKey('Café')).toBe('cafe');
  });
});

describe('interestNormalizedKey', () => {
  it('scopes subs under parent', () => {
    expect(interestNormalizedKey('Biryani', 'food')).toBe('food:biryani');
    expect(interestNormalizedKey('Food')).toBe('food');
  });
});

describe('similarity', () => {
  it('scores exact and near matches', () => {
    expect(similarity('Biryani', 'Biryani')).toBe(1);
    expect(similarity('Biryani', 'Biriyani')).toBeGreaterThan(0.35);
    expect(similarity('Biryani', 'Chess')).toBeLessThan(0.35);
  });
});

describe('slugify', () => {
  it('builds url-ish slugs', () => {
    expect(slugify('Filter coffee')).toBe('filter-coffee');
  });
});
