/**
 * 같이 편집(AC-CO-5~7): 경비·준비물도 항목 단위로 합치고, 지운 항목은 표식으로 지켜요.
 */
import { describe, expect, it } from 'vitest';
import { mergeTrips } from '@/domain/merge';
import { applyTombstones, emptyTombstones, isEmptyTombstones, recordDeletions } from '@/domain/tombstones';
import { TRIP_ROLES, type Expense, type PackingItem, type Trip, expenseSchema, packingItemSchema, tombstonesSchema, tripMemberSchema, tripSchema } from '@/domain/types';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const T0 = '2026-11-01T00:00:00.000Z';
const T1 = '2026-11-02T00:00:00.000Z';
const T2 = '2026-11-03T00:00:00.000Z';
const T3 = '2026-11-04T00:00:00.000Z';

const exp = (id: string, at = T0, over: Partial<Expense> = {}): Expense =>
  expenseSchema.parse({ id, title: `경비 ${id}`, amount: 1000, currency: 'KRW', category: '식사', date: '2026-11-20', createdAt: T0, updatedAt: at, ...over });
const pack = (id: string, at: string | undefined = T0, over: Partial<PackingItem> = {}): PackingItem => packingItemSchema.parse({ id, text: `준비물 ${id}`, updatedAt: at, ...over });
const ids = (list: readonly { id: string }[] | undefined) => (list ?? []).map((x) => x.id).sort();

const tripWith = (over: Partial<Trip>): Trip => makeTrip({ rev: 1, updatedAt: T1, ...over });

describe('expenses·packing 항목 단위 병합', () => {
  it('both sides adding different expenses keeps both — either merge order', () => {
    const mine = tripWith({ expenses: [exp('e0'), exp('mine', T1)] });
    const theirs = tripWith({ expenses: [exp('e0'), exp('theirs', T1)] });
    for (const [a, b] of [[mine, theirs], [theirs, mine]] as const) {
      const { trip, conflicts } = mergeTrips(a, b);
      expect(ids(trip.expenses)).toEqual(['e0', 'mine', 'theirs']);
      expect(conflicts).toEqual([]);
    }
  });

  it('both sides adding different packing items keeps both', () => {
    const mine = tripWith({ packing: [pack('p0'), pack('mine', T1)] });
    const theirs = tripWith({ packing: [pack('p0'), pack('theirs', T1)] });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(ids(trip.packing)).toEqual(['mine', 'p0', 'theirs']);
    expect(conflicts).toEqual([]);
  });

  it('edits to different items on each side both survive', () => {
    const e = [exp('e1'), exp('e2')];
    const mine = tripWith({ expenses: [exp('e1', T2, { amount: 5000 }), e[1]!] });
    const theirs = tripWith({ expenses: [e[0]!, exp('e2', T2, { amount: 7000 })] });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(trip.expenses?.find((x) => x.id === 'e1')?.amount).toBe(5000);
    expect(trip.expenses?.find((x) => x.id === 'e2')?.amount).toBe(7000);
    // 기준(base) 없는 2방향 합치기라 같은 id의 차이는 알림으로 남아요. base가 있는 3방향(mergeWithBase)에서는 충돌이 아니에요.
    expect(conflicts.map((c) => c.id).sort()).toEqual(['e1', 'e2']);
  });

  it('the same expense edited on both sides: later wins and it is reported as a conflict', () => {
    const mine = tripWith({ expenses: [exp('e1', T3, { amount: 5000 })] });
    const theirs = tripWith({ expenses: [exp('e1', T2, { amount: 7000 })] });
    for (const [a, b] of [[mine, theirs], [theirs, mine]] as const) {
      const { trip, conflicts } = mergeTrips(a, b);
      expect(trip.expenses).toHaveLength(1);
      expect(trip.expenses?.[0]?.amount).toBe(5000);
      expect(conflicts).toContainEqual({ kind: 'expense', id: 'e1' });
    }
  });

  it('the same packing item edited on both sides: later wins and it is reported', () => {
    const mine = tripWith({ packing: [pack('p1', T2, { done: true })] });
    const theirs = tripWith({ packing: [pack('p1', T3, { text: '여권' })] });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(trip.packing?.[0]?.text).toBe('여권');
    expect(conflicts).toContainEqual({ kind: 'packing', id: 'p1' });
  });

  it('packing items from older payloads without updatedAt merge (missing stamp counts as oldest)', () => {
    const mine = tripWith({ packing: [pack('p1', undefined, { done: false })] });
    const theirs = tripWith({ packing: [pack('p1', T2, { done: true })] });
    expect(mergeTrips(mine, theirs).trip.packing?.[0]?.done).toBe(true);
    expect(mergeTrips(theirs, mine).trip.packing?.[0]?.done).toBe(true);
  });

  it('a trip with expenses on one side only keeps them; neither side → field stays absent', () => {
    expect(ids(mergeTrips(tripWith({ expenses: [exp('e1')] }), tripWith({})).trip.expenses)).toEqual(['e1']);
    const none = mergeTrips(tripWith({}), tripWith({})).trip;
    expect(none.expenses).toBeUndefined();
    expect(none.packing).toBeUndefined();
  });

  it('a deleted expense or packing item does not come back, in both orders', () => {
    const before = tripWith({ expenses: [exp('e1'), exp('e2')], packing: [pack('p1'), pack('p2')] });
    const deleter = recordDeletions(before, { ...before, expenses: [exp('e2')], packing: [pack('p2')], updatedAt: T2 }, T2);
    expect(deleter.deleted?.expenses).toEqual({ e1: T2 });
    expect(deleter.deleted?.packing).toEqual({ p1: T2 });
    const other = { ...before, updatedAt: T1 };
    for (const [a, b] of [[deleter, other], [other, deleter]] as const) {
      const { trip } = mergeTrips(a, b);
      expect(ids(trip.expenses)).toEqual(['e2']);
      expect(ids(trip.packing)).toEqual(['p2']);
      expect(trip.deleted?.expenses?.e1).toBe(T2);
    }
  });

  it('an expense edited after the other side deleted it stays (and its tombstone goes)', () => {
    const before = tripWith({ expenses: [exp('e1')] });
    const deleter = recordDeletions(before, { ...before, expenses: [], updatedAt: T1 }, T1);
    const editor = { ...before, expenses: [exp('e1', T3, { amount: 9 })] };
    const { trip } = mergeTrips(deleter, editor);
    expect(trip.expenses?.[0]?.amount).toBe(9);
    expect(trip.deleted?.expenses?.e1).toBeUndefined();
  });

  it('converges: merging the result again with either side adds nothing', () => {
    const mine = tripWith({ expenses: [exp('a', T1), exp('c', T2)] });
    const theirs = tripWith({ expenses: [exp('b', T1), exp('c', T3, { amount: 1 })] });
    const once = mergeTrips(mine, theirs).trip;
    expect(ids(mergeTrips(once, mine).trip.expenses)).toEqual(ids(once.expenses));
    expect(mergeTrips(once, theirs).trip.expenses).toEqual(once.expenses);
  });
});

describe('기존 항목(장소·일정·방문·메모) 동작은 그대로', () => {
  it('places still merge per item and deletes still stick', () => {
    const a = tripWith({ places: [makePlace('x', { updatedAt: T0 }), makePlace('mine', { updatedAt: T1 })] });
    const b = tripWith({ places: [makePlace('x', { updatedAt: T0 }), makePlace('theirs', { updatedAt: T1 })], schedule: [makeItem('s', 'x', '2026-11-20', '09:00', '10:00', { updatedAt: T1 })] });
    const { trip, conflicts } = mergeTrips(a, b);
    expect(ids(trip.places)).toEqual(['mine', 'theirs', 'x']);
    expect(ids(trip.schedule)).toEqual(['s']);
    expect(conflicts).toEqual([]);
  });

  it('expense differences alone no longer raise a whole-trip conflict', () => {
    const { conflicts } = mergeTrips(tripWith({ expenses: [exp('a')] }), tripWith({ expenses: [exp('b')] }));
    expect(conflicts.find((c) => c.kind === 'trip')).toBeUndefined();
  });
});

describe('스키마 (추가만)', () => {
  it('old tombstones without the new keys parse with {} defaults', () => {
    const parsed = tombstonesSchema.parse({ places: { a: T0 } });
    expect(parsed.expenses).toEqual({});
    expect(parsed.packing).toEqual({});
    expect(isEmptyTombstones(emptyTombstones())).toBe(true);
    expect(isEmptyTombstones({ ...emptyTombstones(), packing: { p: T0 } })).toBe(false);
  });

  it('a trip with old-shape deleted still parses and applyTombstones handles missing lists', () => {
    const raw = JSON.parse(JSON.stringify(makeTrip({ deleted: { places: { a: T0 }, schedule: {}, visits: {}, notes: {} } as never })));
    delete raw.deleted.expenses;
    expect(tripSchema.parse(raw).deleted?.expenses).toEqual({});
    const out = applyTombstones({ places: [], schedule: [], visits: [], notes: [] }, emptyTombstones());
    expect(out.lists.expenses).toEqual([]);
  });

  it('updatedBy is optional everywhere and survives a merge', () => {
    expect(expenseSchema.parse({ ...exp('e'), updatedBy: undefined }).updatedBy).toBeUndefined();
    const mine = tripWith({ expenses: [exp('e', T2, { updatedBy: 'u1' })], packing: [pack('p', T2, { updatedBy: 'u1' })] });
    const theirs = tripWith({ expenses: [exp('e', T1, { updatedBy: 'u2' })], packing: [pack('p', T1, { updatedBy: 'u2' })] });
    const { trip } = mergeTrips(mine, theirs);
    expect(trip.expenses?.[0]?.updatedBy).toBe('u1');
    expect(trip.packing?.[0]?.updatedBy).toBe('u1');
    const p = makePlace('pl', { updatedAt: T0 });
    expect(tripSchema.parse({ ...JSON.parse(JSON.stringify(tripWith({}))), places: [{ ...p, updatedBy: 'u9' }] }).places[0]?.updatedBy).toBe('u9');
  });

  it('exports roles and a member schema outside Trip', () => {
    expect(TRIP_ROLES).toEqual(['owner', 'editor', 'viewer']);
    expect(tripMemberSchema.parse({ userId: 'u1', nickname: '민지', role: 'editor' }).role).toBe('editor');
    expect(tripMemberSchema.safeParse({ userId: 'u1', nickname: '민지', role: 'admin' }).success).toBe(false);
    expect('members' in tripSchema.shape).toBe(false);
  });
});
