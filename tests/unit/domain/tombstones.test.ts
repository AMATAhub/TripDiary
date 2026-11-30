/**
 * 삭제 표식(tombstone): 지운 항목이 합치기에서 되살아나지 않는지.
 * 두 탭(A·B)이 같은 여행을 동시에 고치는 상황을 순수 함수로 재현해요.
 */
import { describe, expect, it } from 'vitest';
import { mergeTrips, sameTripContent } from '@/domain/merge';
import {
  TOMBSTONE_TTL_DAYS,
  applyTombstones,
  emptyTombstones,
  isBuried,
  laterThan,
  mergeTombstones,
  pruneTombstones,
  recordDeletions,
  tombstonesOf,
} from '@/domain/tombstones';
import { LIMITS, type Trip, dayNoteSchema, tripSchema, visitSchema } from '@/domain/types';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const T3 = '2026-11-04T00:00:00.000Z';

const place = (id: string, at = T0, name = `장소 ${id}`) => makePlace(id, { updatedAt: at, name });
const item = (id: string, placeId: string, at = T0) => makeItem(id, placeId, '2026-11-20', '09:00', '10:00', { updatedAt: at });
const visit = (id: string, at = T0) => visitSchema.parse({ id, date: '2026-11-20', title: `방문 ${id}`, updatedAt: at });
const note = (date: string, text: string, at = T0) => dayNoteSchema.parse({ date, text, updatedAt: at });

function base(): Trip {
  return makeTrip({
    places: [place('a'), place('b')],
    schedule: [item('s1', 'a'), item('s2', 'b')],
    visits: [visit('v1')],
    notes: [note('2026-11-20', '첫날')],
    rev: 1,
    updatedAt: T0,
  });
}

/** 화면에서 고친 것처럼: updater를 적용하고 store.putTrip처럼 표식을 남겨요 */
function save(trip: Trip, at: string, updater: (trip: Trip) => Trip): Trip {
  return { ...recordDeletions(trip, updater(trip), at), rev: trip.rev + 1, updatedAt: at };
}

const removePlace = (id: string) => (trip: Trip): Trip => ({ ...trip, places: trip.places.filter((p) => p.id !== id), schedule: trip.schedule.filter((s) => s.placeId !== id) });
const renamePlace = (id: string, name: string, at: string) => (trip: Trip): Trip => ({ ...trip, places: trip.places.map((p) => (p.id === id ? { ...p, name, updatedAt: at } : p)) });
const ids = (list: readonly { id: string }[]) => list.map((entry) => entry.id).sort();

describe('recordDeletions (저장할 때 표식 남기기)', () => {
  it('records every removed place, schedule item, visit and note with the save time', () => {
    const trip = base();
    const next = save(trip, T1, (t) => ({ ...removePlace('a')(t), visits: [], notes: [] }));
    expect(next.deleted).toEqual({ places: { a: T1 }, schedule: { s1: T1 }, visits: { v1: T1 }, notes: { '2026-11-20': T1 }, expenses: {}, packing: {} });
    expect(tripSchema.safeParse(next).success).toBe(true);
  });

  it('leaves no tombstone field when nothing was removed', () => {
    const next = save(base(), T1, renamePlace('a', '새 이름', T1));
    expect(next.deleted).toBeUndefined();
  });

  it('undo (re-adding the item) clears the tombstone and makes the item newer than it', () => {
    const trip = base();
    const deleted = save(trip, T1, removePlace('a'));
    const undone = save(deleted, T2, (t) => ({ ...t, places: [...t.places, place('a')], schedule: [...t.schedule, item('s1', 'a')] }));
    expect(undone.deleted).toBeUndefined();
    expect(undone.places.find((p) => p.id === 'a')?.updatedAt).toBe(T2);
    expect(undone.schedule.find((s) => s.id === 's1')?.updatedAt).toBe(T2);
  });

  it('undo with a frozen clock still ends up strictly newer than the tombstone', () => {
    const deleted = save(base(), T1, removePlace('b'));
    const undone = save(deleted, T1, (t) => ({ ...t, places: [...t.places, place('b')] }));
    const restored = undone.places.find((p) => p.id === 'b');
    expect(restored && restored.updatedAt > T1).toBe(true);
    expect(laterThan(T1, T1) > T1).toBe(true);
    expect(laterThan(T1, T2)).toBe(T2);
  });

  it('keeps tombstones from the stored version even when the caller passes an older copy', () => {
    const deleted = save(base(), T1, removePlace('b'));
    const stale = { ...deleted, deleted: undefined };
    const next = recordDeletions(deleted, stale, T2);
    expect(next.deleted?.places.b).toBe(T1);
  });

  it('passes unvalidated input through untouched (missing or non-array lists are left for the schema)', () => {
    const partial = { ...base(), visits: undefined, notes: 'oops' } as unknown as Trip;
    const out = recordDeletions(base(), partial, T1);
    expect(out.visits).toBeUndefined();
    expect(out.notes as unknown).toBe('oops');
    expect(tripSchema.safeParse(out).success).toBe(false);
    const fresh = recordDeletions(undefined, { ...base(), visits: undefined, notes: undefined } as unknown as Trip, T1);
    expect(tripSchema.parse(fresh).visits).toEqual([]);
  });

  it('a note emptied and written again on the same date is a new note', () => {
    const cleared = save(base(), T1, (t) => ({ ...t, notes: [] }));
    expect(cleared.deleted?.notes['2026-11-20']).toBe(T1);
    const rewritten = save(cleared, T2, (t) => ({ ...t, notes: [note('2026-11-20', '다시 씀', T2)] }));
    expect(rewritten.deleted).toBeUndefined();
    expect(rewritten.notes[0]?.text).toBe('다시 씀');
  });
});

describe('mergeTrips with tombstones (두 탭 동시 편집)', () => {
  it('a delete on one side is not resurrected by the other side’s unrelated edit — both merge orders', () => {
    const start = base();
    const a = save(start, T1, removePlace('a'));
    const b = save(start, T2, renamePlace('b', 'B에서 고침', T2));
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const { trip } = mergeTrips(x, y);
      expect(ids(trip.places)).toEqual(['b']);
      expect(ids(trip.schedule)).toEqual(['s2']);
      expect(trip.places[0]?.name).toBe('B에서 고침');
      expect(trip.deleted?.places.a).toBe(T1);
    }
  });

  it('delete after edit wins: B edits the place first, A deletes it later', () => {
    const start = base();
    const b = save(start, T1, renamePlace('a', '먼저 고침', T1));
    const a = save(start, T2, removePlace('a'));
    expect(ids(mergeTrips(a, b).trip.places)).toEqual(['b']);
    expect(ids(mergeTrips(b, a).trip.places)).toEqual(['b']);
  });

  it('edit after delete wins: A deletes first, B edits later — the item stays and its tombstone goes', () => {
    const start = base();
    const a = save(start, T1, removePlace('a'));
    const b = save(start, T2, renamePlace('a', '나중에 고침', T2));
    for (const [x, y] of [[a, b], [b, a]] as const) {
      const { trip } = mergeTrips(x, y);
      expect(trip.places.find((p) => p.id === 'a')?.name).toBe('나중에 고침');
      expect(trip.deleted?.places.a).toBeUndefined();
      // 같이 지워졌던 일정(s1)은 B가 고치지 않았으니 지워진 채예요
      expect(trip.deleted?.schedule.s1).toBe(T1);
      expect(ids(trip.schedule)).toEqual(['s2']);
    }
  });

  it('a delete on both sides stays deleted and keeps the later tombstone', () => {
    const start = base();
    const a = save(start, T1, (t) => ({ ...t, visits: [] }));
    const b = save(start, T2, (t) => ({ ...t, visits: [] }));
    const { trip } = mergeTrips(a, b);
    expect(trip.visits).toEqual([]);
    expect(trip.deleted?.visits.v1).toBe(T2);
  });

  it('undo on one side beats the tombstone the other side already received', () => {
    const start = base();
    const deleted = save(start, T1, (t) => ({ ...t, visits: [] }));
    const otherTab = save(deleted, T2, renamePlace('b', '다른 탭', T2)); // 다른 탭은 삭제 표식을 받은 뒤 다른 것을 고쳤어요
    const undone = save(deleted, T3, (t) => ({ ...t, visits: [...t.visits, visit('v1')] }));
    for (const [x, y] of [[undone, otherTab], [otherTab, undone]] as const) {
      const { trip } = mergeTrips(x, y);
      expect(ids(trip.visits)).toEqual(['v1']);
      expect(trip.places.find((p) => p.id === 'b')?.name).toBe('다른 탭');
      expect(trip.deleted).toBeUndefined();
    }
  });

  it('deleted notes (by date) and visits are not resurrected', () => {
    const start = base();
    const a = save(start, T1, (t) => ({ ...t, notes: [], visits: [] }));
    const b = save(start, T2, (t) => ({ ...t, name: '이름만 바꿈' }));
    const { trip } = mergeTrips(b, a);
    expect(trip.notes).toEqual([]);
    expect(trip.visits).toEqual([]);
    expect(trip.name).toBe('이름만 바꿈');
  });

  it('a schedule item added after its place was deleted brings the place back (일정을 조용히 버리지 않아요)', () => {
    const start = base();
    const a = save(start, T1, removePlace('b'));
    const b = save(start, T2, (t) => ({ ...t, schedule: [...t.schedule, item('s9', 'b', T2)] }));
    const { trip } = mergeTrips(a, b);
    expect(ids(trip.schedule)).toEqual(['s1', 's9']);
    expect(trip.places.find((p) => p.id === 'b')?.updatedAt).toBe(T2);
    expect(trip.deleted?.places.b).toBeUndefined();
    // 다음 합치기에서도 남아요 (아직 표식을 가진 쪽과 합쳐도)
    expect(ids(mergeTrips(a, trip).trip.places)).toEqual(['a', 'b']);
  });

  it('converges: merging the result again with either side changes nothing', () => {
    const start = base();
    const a = save(start, T1, removePlace('a'));
    const b = save(start, T2, (t) => ({ ...renamePlace('b', 'B', T2)(t), notes: [] }));
    const merged = mergeTrips(a, b).trip;
    expect(sameTripContent(mergeTrips(merged, a).trip, merged)).toBe(true);
    expect(sameTripContent(mergeTrips(b, merged).trip, merged)).toBe(true);
    expect(tripSchema.safeParse(merged).success).toBe(true);
  });

  it('trips without tombstones (old records) merge exactly as before (union by id)', () => {
    const mine = makeTrip({ places: [place('a'), place('mine')], updatedAt: T2 });
    const theirs = makeTrip({ places: [place('a')], updatedAt: T2 });
    const { trip } = mergeTrips(mine, theirs);
    expect(ids(trip.places)).toEqual(['a', 'mine']);
    expect(trip.deleted).toBeUndefined();
  });
});

describe('pruning and limits', () => {
  it('drops tombstones older than the TTL when saving', () => {
    const old = '2026-01-01T00:00:00.000Z';
    const trip = makeTrip({ deleted: { places: { gone: old }, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: {} } });
    const now = '2026-11-14T00:00:00.000Z';
    expect(recordDeletions(trip, trip, now).deleted).toBeUndefined();
    const fresh = '2026-11-10T00:00:00.000Z';
    const recent = makeTrip({ deleted: { places: { gone: fresh }, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: {} } });
    expect(recordDeletions(recent, recent, now).deleted?.places.gone).toBe(fresh);
    expect(TOMBSTONE_TTL_DAYS).toBe(90);
  });

  it('caps each kind at the newest entries', () => {
    const marks = emptyTombstones();
    for (let i = 0; i < LIMITS.maxTombstonesPerKind + 50; i += 1) marks.schedule[`s${i}`] = new Date(Date.parse(T0) + i * 1000).toISOString();
    const pruned = pruneTombstones(marks, T1);
    expect(Object.keys(pruned.schedule)).toHaveLength(LIMITS.maxTombstonesPerKind);
    expect(pruned.schedule.s0).toBeUndefined();
    expect(pruned.schedule[`s${LIMITS.maxTombstonesPerKind + 49}`]).toBeDefined();
  });

  it('merges tombstones by taking the later time and applyTombstones drops stale marks of surviving items', () => {
    const merged = mergeTombstones({ ...emptyTombstones(), places: { a: T1, b: T2 } }, { ...emptyTombstones(), places: { a: T3 } });
    expect(merged.places).toEqual({ a: T3, b: T2 });
    const { lists, tombstones } = applyTombstones({ places: [place('a', T0), place('b', T3)], schedule: [], visits: [], notes: [] }, merged);
    expect(ids(lists.places)).toEqual(['b']);
    expect(tombstones.places).toEqual({ a: T3 });
    expect(isBuried({ updatedAt: T1 }, T1)).toBe(true);
    expect(isBuried({ updatedAt: T2 }, T1)).toBe(false);
    expect(isBuried({ updatedAt: T2 }, undefined)).toBe(false);
  });
});

describe('schema', () => {
  it('parses trips without the field (every existing record and backup) and ignores a broken field instead of dropping the trip', () => {
    const plain = makeTrip();
    expect(plain.deleted).toBeUndefined();
    expect(tombstonesOf(plain)).toEqual(emptyTombstones());
    const broken = tripSchema.safeParse({ ...plain, deleted: { places: { a: 42 } } });
    expect(broken.success).toBe(true);
    expect(broken.success && broken.data.deleted).toBeUndefined();
    const partial = tripSchema.parse({ ...plain, deleted: { notes: { '2026-11-20': T1 } } });
    expect(partial.deleted).toEqual({ places: {}, schedule: {}, visits: {}, notes: { '2026-11-20': T1 }, expenses: {}, packing: {} });
  });
});
