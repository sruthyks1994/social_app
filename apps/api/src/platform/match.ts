/** Interest / place compatibility scoring for discovery. */

export type MatchInterest = {
  id: string;
  name: string;
  kind: 'parent' | 'sub';
  parentId: string | null;
};

export type MatchPlace = {
  id: string;
  name: string;
};

export type MatchBreakdown = {
  matchPct: number;
  sharedInterests: string[];
  sharedPlaces: string[];
};

const W_PARENT = 1.0;
const W_SUB = 1.5;
const W_SAME_PARENT_DIFF_SUB = 0.4;
const W_PLACE = 1.2;

function weightFor(kind: 'parent' | 'sub') {
  return kind === 'sub' ? W_SUB : W_PARENT;
}

/**
 * Weighted Jaccard over interests + places.
 * Same-parent / different-sub pairs get partial credit in the intersection only.
 */
export function computeMatch(
  aInterests: MatchInterest[],
  bInterests: MatchInterest[],
  aPlaces: MatchPlace[],
  bPlaces: MatchPlace[],
): MatchBreakdown {
  const aIds = new Set(aInterests.map((i) => i.id));
  const bIds = new Set(bInterests.map((i) => i.id));
  const aByParent = groupSubsByParent(aInterests);
  const bByParent = groupSubsByParent(bInterests);

  let sharedW = 0;
  let unionW = 0;
  const sharedInterests: string[] = [];
  const counted = new Set<string>();

  for (const i of aInterests) {
    const w = weightFor(i.kind);
    if (bIds.has(i.id)) {
      sharedW += w;
      unionW += w;
      counted.add(i.id);
      sharedInterests.push(i.name);
    } else {
      unionW += w;
    }
  }
  for (const i of bInterests) {
    if (counted.has(i.id)) continue;
    unionW += weightFor(i.kind);
  }

  // Partial credit: share a parent via different subs (once per parent).
  const parentsSeen = new Set<string>();
  for (const [parentId, aSubs] of aByParent) {
    const bSubs = bByParent.get(parentId);
    if (!bSubs?.size || !aSubs.size) continue;
    const overlap = [...aSubs].some((id) => bSubs.has(id));
    if (overlap) continue; // already counted exact sub matches
    if (parentsSeen.has(parentId)) continue;
    // Only if neither side selected the parent itself as shared.
    const parentOnA = aInterests.find(
      (i) => i.id === parentId || (i.kind === 'parent' && i.id === parentId),
    );
    const parentShared =
      parentOnA && bIds.has(parentOnA.id) && aIds.has(parentOnA.id);
    if (parentShared) continue;
    parentsSeen.add(parentId);
    sharedW += W_SAME_PARENT_DIFF_SUB;
    // Partial signal is intersection-only; do not inflate union beyond existing sub weights.
  }

  const bPlaceIds = new Set(bPlaces.map((p) => p.id));
  const sharedPlaces: string[] = [];
  const placeCounted = new Set<string>();
  for (const p of aPlaces) {
    if (bPlaceIds.has(p.id)) {
      sharedW += W_PLACE;
      unionW += W_PLACE;
      placeCounted.add(p.id);
      sharedPlaces.push(p.name);
    } else {
      unionW += W_PLACE;
    }
  }
  for (const p of bPlaces) {
    if (placeCounted.has(p.id)) continue;
    unionW += W_PLACE;
  }

  const matchPct =
    unionW <= 0 ? 0 : Math.max(0, Math.min(100, Math.round((100 * sharedW) / unionW)));

  return {
    matchPct,
    sharedInterests: [...new Set(sharedInterests)].slice(0, 8),
    sharedPlaces: [...new Set(sharedPlaces)].slice(0, 6),
  };
}

function groupSubsByParent(items: MatchInterest[]) {
  const map = new Map<string, Set<string>>();
  for (const i of items) {
    if (i.kind !== 'sub' || !i.parentId) continue;
    let set = map.get(i.parentId);
    if (!set) {
      set = new Set();
      map.set(i.parentId, set);
    }
    set.add(i.id);
  }
  return map;
}
