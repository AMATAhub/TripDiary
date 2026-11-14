/**
 * 같은 여행이 두 곳(탭·기기)에서 바뀌었을 때 항목 단위로 합쳐요.
 * 규칙: 항목(id)마다 updatedAt이 더 나중인 쪽을 남겨요. 양쪽 모두에서 같은 항목이
 * 서로 다르게 바뀌었으면 conflicts에 기록해서 사용자에게 알릴 수 있게 해요.
 */
import type { Trip } from './types';

export interface MergeConflict {
  kind: 'trip' | 'place' | 'schedule' | 'visit' | 'note';
  id: string;
}

interface Stamped {
  updatedAt: string;
}

function mergeList<T extends Stamped>(
  mine: readonly T[],
  theirs: readonly T[],
  keyOf: (item: T) => string,
  kind: MergeConflict['kind'],
  conflicts: MergeConflict[],
): T[] {
  const result = new Map<string, T>();
  for (const item of theirs) result.set(keyOf(item), item);
  for (const item of mine) {
    const key = keyOf(item);
    const other = result.get(key);
    if (!other) {
      result.set(key, item);
      continue;
    }
    if (JSON.stringify(other) === JSON.stringify(item)) continue;
    conflicts.push({ kind, id: key });
    if (item.updatedAt >= other.updatedAt) result.set(key, item);
  }
  return [...result.values()];
}

export function mergeTrips(mine: Trip, theirs: Trip): { trip: Trip; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [];
  const newer = mine.updatedAt >= theirs.updatedAt ? mine : theirs;
  const { places: _p, schedule: _s, visits: _v, notes: _n, rev: _r, updatedAt: _u, ...mineTop } = mine;
  const { places: _p2, schedule: _s2, visits: _v2, notes: _n2, rev: _r2, updatedAt: _u2, ...theirsTop } = theirs;
  void [_p, _s, _v, _n, _r, _u, _p2, _s2, _v2, _n2, _r2, _u2];
  if (JSON.stringify(mineTop) !== JSON.stringify(theirsTop)) conflicts.push({ kind: 'trip', id: mine.id });

  const places = mergeList(mine.places, theirs.places, (item) => item.id, 'place', conflicts);
  const placeIds = new Set(places.map((place) => place.id));
  const trip: Trip = {
    ...newer,
    places,
    schedule: mergeList(mine.schedule, theirs.schedule, (item) => item.id, 'schedule', conflicts).filter((item) => placeIds.has(item.placeId)),
    visits: mergeList(mine.visits, theirs.visits, (item) => item.id, 'visit', conflicts),
    notes: mergeList(mine.notes, theirs.notes, (item) => item.date, 'note', conflicts),
    rev: Math.max(mine.rev, theirs.rev) + 1,
    updatedAt: newer.updatedAt,
  };
  return { trip, conflicts };
}
