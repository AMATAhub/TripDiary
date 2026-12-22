/**
 * 같은 여행이 두 곳(탭·기기)에서 바뀌었을 때 항목 단위로 합쳐요.
 * 규칙:
 * - 항목(id, 메모는 날짜)마다 updatedAt이 더 나중인 쪽을 남겨요. 같은 시각이면 내용으로 정해서
 *   어느 쪽에서 합쳐도 같은 결과가 나와요(두 탭이 서로 다른 값을 주고받으며 끝없이 저장하지 않게).
 * - 지운 항목은 삭제 표식(trip.deleted, src/domain/tombstones.ts)으로 판단해요. 표식보다 나중에 고친 항목만 남아요.
 * - 양쪽 모두에서 같은 항목이 서로 다르게 바뀌었으면 conflicts에 기록해서 사용자에게 알릴 수 있게 해요.
 */
import { applyTombstones, isEmptyTombstones, mergeTombstones } from './tombstones';
import type { Place, ScheduleItem, Tombstones, Trip } from './types';

/** 합치기가 알리는 충돌. 경비·준비물은 같이 편집(2026-11)에서 더해졌어요. */
export interface MergeConflict {
  kind: 'trip' | 'place' | 'schedule' | 'visit' | 'note' | 'expense' | 'packing';
  id: string;
}

/** 준비물처럼 updatedAt이 없는 옛 항목은 가장 오래된 값으로 봐요 */
interface Stamped {
  updatedAt?: string;
}

/** 키 순서와 undefined에 흔들리지 않는 직렬화 (비교용) */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

/** 더 나중에 고친 쪽. 같은 시각이면 내용 순서로 정해요(양쪽에서 같은 답). */
function pickNewer<T extends Stamped>(a: T, b: T, fingerprint: (item: T) => string = stableStringify): T {
  const at = a.updatedAt ?? '';
  const bt = b.updatedAt ?? '';
  if (at !== bt) return at > bt ? a : b;
  return fingerprint(a) >= fingerprint(b) ? a : b;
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
    if (stableStringify(other) === stableStringify(item)) continue;
    conflicts.push({ kind, id: key });
    result.set(key, pickNewer(item, other));
  }
  return [...result.values()];
}

type ListKey = 'places' | 'schedule' | 'visits' | 'notes' | 'deleted' | 'rev' | 'updatedAt';
export type TripTopFields = Omit<Trip, ListKey>;

/** 목록·표식·rev·updatedAt을 뺀 여행 필드 (이름·날짜·여행지 …) */
export function topFieldsOf(trip: Trip): TripTopFields {
  const { places: _p, schedule: _s, visits: _v, notes: _n, deleted: _d, rev: _r, updatedAt: _u, ...top } = trip;
  void [_p, _s, _v, _n, _d, _r, _u];
  return top;
}

/**
 * 표식 때문에 장소가 지워졌는데 그 장소를 가리키는 일정이 표식보다 나중에 고쳐졌으면(지운 뒤 다른 쪽에서 일정에 넣음)
 * 장소를 되살려 일정을 지켜요. 되살린 장소는 updatedAt을 그 일정 시각으로 올려 다음 합치기에서도 남아요.
 * 되살릴 수 없는 일정(어느 쪽에도 장소가 없음)은 빼요.
 */
export function keepSchedulePlaces(
  places: readonly Place[],
  schedule: readonly ScheduleItem[],
  sources: readonly (readonly Place[])[],
  tombstones: Tombstones,
): { places: Place[]; schedule: ScheduleItem[]; tombstones: Tombstones } {
  const out = [...places];
  const ids = new Set(out.map((place) => place.id));
  const marks = { ...tombstones, places: { ...tombstones.places } };
  for (const item of schedule) {
    if (ids.has(item.placeId)) continue;
    const deletedAt = marks.places[item.placeId];
    if (deletedAt !== undefined && (item.updatedAt ?? '') <= deletedAt) continue;
    const found = sources.flatMap((list) => list.filter((place) => place.id === item.placeId)).reduce<Place | undefined>((best, place) => (best ? pickNewer(best, place) : place), undefined);
    if (!found) continue;
    out.push(found.updatedAt >= item.updatedAt ? found : { ...found, updatedAt: item.updatedAt });
    ids.add(found.id);
    delete marks.places[found.id];
  }
  return { places: out, schedule: schedule.filter((item) => ids.has(item.placeId)), tombstones: marks };
}

/**
 * 다이어리 꾸미기는 나중에 꾸민 쪽을 통째로 써요(배치라서 조각끼리 섞으면 겹쳐요). 같은 시각이면 어느 기기에서나 같은 쪽을 골라요.
 * 한쪽에 없으면 있는 쪽을 지켜요: 꾸미기를 모르는 옛 버전이 여행을 고치면 이 칸이 빠진 채 올라와요.
 */
export function pickDecor(mine: Trip['decor'], theirs: Trip['decor']): Trip['decor'] {
  if (!mine || !theirs) return mine ?? theirs;
  return pickNewer(mine, theirs);
}

/** 경비·준비물·꾸미기를 뺀 여행 필드 */
export type TripScalarFields = Omit<TripTopFields, 'expenses' | 'packing' | 'decor'>;

/** 경비·준비물은 항목 단위로, 꾸미기는 따로 합치니까 여행 필드 비교에서는 빼요 (topFieldsOf는 그대로 두어 옛 호출부가 깨지지 않아요) */
export function topWithoutCollections(trip: Trip): TripScalarFields {
  const { expenses: _e, packing: _p, decor: _d, ...rest } = topFieldsOf(trip);
  void [_e, _p, _d];
  return rest;
}

export function mergeTrips(mine: Trip, theirs: Trip): { trip: Trip; conflicts: MergeConflict[] } {
  const conflicts: MergeConflict[] = [];
  const mineTop = topWithoutCollections(mine);
  const theirsTop = topWithoutCollections(theirs);
  const sameTop = stableStringify(mineTop) === stableStringify(theirsTop);
  if (!sameTop) conflicts.push({ kind: 'trip', id: mine.id });
  const newer = pickNewer(mine, theirs, (trip) => stableStringify(topWithoutCollections(trip)));

  const union = {
    places: mergeList(mine.places, theirs.places, (item) => item.id, 'place', conflicts),
    schedule: mergeList(mine.schedule, theirs.schedule, (item) => item.id, 'schedule', conflicts),
    visits: mergeList(mine.visits, theirs.visits, (item) => item.id, 'visit', conflicts),
    notes: mergeList(mine.notes, theirs.notes, (item) => item.date, 'note', conflicts),
    expenses: mergeList(mine.expenses ?? [], theirs.expenses ?? [], (item) => item.id, 'expense', conflicts),
    packing: mergeList(mine.packing ?? [], theirs.packing ?? [], (item) => item.id, 'packing', conflicts),
  };
  // 양쪽 모두 필드가 없고 표식도 없으면 없는 채로 둬요 (옛 여행 모양 유지)
  const hasCollections = (key: 'expenses' | 'packing') => mine[key] !== undefined || theirs[key] !== undefined;
  const applied = applyTombstones(union, mergeTombstones(mine.deleted, theirs.deleted));
  const kept = keepSchedulePlaces(applied.lists.places, applied.lists.schedule, [mine.places, theirs.places], applied.tombstones);

  const decor = pickDecor(mine.decor, theirs.decor);

  const trip: Trip = {
    ...topWithoutCollections(newer),
    places: kept.places,
    schedule: kept.schedule,
    visits: applied.lists.visits,
    notes: applied.lists.notes,
    ...(hasCollections('expenses') ? { expenses: applied.lists.expenses } : {}),
    ...(hasCollections('packing') ? { packing: applied.lists.packing } : {}),
    ...(decor ? { decor } : {}),
    ...(isEmptyTombstones(kept.tombstones) ? {} : { deleted: kept.tombstones }),
    rev: Math.max(mine.rev, theirs.rev) + 1,
    updatedAt: newer.updatedAt,
  };
  return { trip, conflicts };
}

/** rev·updatedAt과 목록 순서를 빼고 두 여행의 내용이 같은지 (탭 동기화에서 다시 저장할 필요가 있는지 판단) */
export function sameTripContent(a: Trip, b: Trip): boolean {
  const normalize = (trip: Trip) => {
    const byId = <T extends { id: string }>(items: readonly T[]) => [...items].sort((x, y) => (x.id < y.id ? -1 : x.id > y.id ? 1 : 0));
    const marks = trip.deleted && !isEmptyTombstones(trip.deleted) ? trip.deleted : undefined;
    return stableStringify({
      ...topFieldsOf(trip),
      places: byId(trip.places),
      schedule: byId(trip.schedule),
      visits: byId(trip.visits),
      expenses: trip.expenses ? byId(trip.expenses) : undefined,
      packing: trip.packing ? byId(trip.packing) : undefined,
      notes: [...trip.notes].sort((x, y) => (x.date < y.date ? -1 : x.date > y.date ? 1 : 0)),
      deleted: marks,
    });
  };
  return normalize(a) === normalize(b);
}
