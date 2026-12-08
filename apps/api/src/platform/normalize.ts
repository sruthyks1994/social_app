/** Shared text normalization for interest / place dedupe and soft spell suggestions. */

/** Lowercase, NFKC, strip diacritics, collapse punctuation/whitespace. */
export function normalizeKey(input: string): string {
  return input
    .normalize('NFKC')
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]+/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

export function slugify(input: string): string {
  const key = normalizeKey(input).replace(/\s+/g, '-');
  return key.slice(0, 48) || 'tag';
}

/** Character bigrams for a cheap Jaccard similarity (0–1). */
export function similarity(a: string, b: string): number {
  const x = normalizeKey(a);
  const y = normalizeKey(b);
  if (!x || !y) return 0;
  if (x === y) return 1;
  const grams = (s: string) => {
    const out = new Set<string>();
    const padded = ` ${s} `;
    for (let i = 0; i < padded.length - 1; i++) out.add(padded.slice(i, i + 2));
    return out;
  };
  const A = grams(x);
  const B = grams(y);
  let inter = 0;
  for (const g of A) if (B.has(g)) inter++;
  return inter / (A.size + B.size - inter);
}

export function interestNormalizedKey(
  name: string,
  parentKey?: string | null,
): string {
  const self = normalizeKey(name);
  return parentKey ? `${parentKey}:${self}` : self;
}
