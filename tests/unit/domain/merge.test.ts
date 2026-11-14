import { describe, expect, it } from 'vitest';
import { mergeTrips, sameTripContent } from '@/domain/merge';
import { dayNoteSchema, visitSchema } from '@/domain/types';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const T1 = '2026-11-01T00:00:00.000Z';
const T2 = '2026-11-02T00:00:00.000Z';
const T3 = '2026-11-03T00:00:00.000Z';

const place = (id: string, over: Parameters<typeof makePlace>[1] = {}) => makePlace(id, { updatedAt: T1, ...over });
const item = (id: string, placeId: string, over: Parameters<typeof makeItem>[5] = {}) => makeItem(id, placeId, '2026-11-20', '09:00', '10:00', { updatedAt: T1, ...over });

describe('mergeTrips', () => {
  it('reports no conflicts for identical trips and bumps rev', () => {
    const trip = makeTrip({ places: [place('a')], schedule: [item('s1', 'a')], rev: 4 });
    const { trip: merged, conflicts } = mergeTrips(trip, structuredClone(trip));
    expect(conflicts).toEqual([]);
    expect(merged.rev).toBe(5);
    expect(merged.places).toHaveLength(1);
    expect(merged.schedule).toHaveLength(1);
  });

  it('takes the higher rev of the two plus one', () => {
    const base = makeTrip({ rev: 3 });
    expect(mergeTrips(base, { ...base, rev: 9 }).trip.rev).toBe(10);
    expect(mergeTrips({ ...base, rev: 12 }, base).trip.rev).toBe(13);
  });

  it('unions items added on each side without conflicts', () => {
    const mine = makeTrip({ places: [place('a'), place('mine')], updatedAt: T2 });
    const theirs = makeTrip({ places: [place('a'), place('theirs')], updatedAt: T2 });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(conflicts).toEqual([]);
    expect(trip.places.map((p) => p.id).sort()).toEqual(['a', 'mine', 'theirs']);
  });

  it('flags a conflict when the same item differs and keeps the newer one', () => {
    const mine = makeTrip({ places: [place('a', { name: '내 이름', updatedAt: T3 })], updatedAt: T3 });
    const theirs = makeTrip({ places: [place('a', { name: '남의 이름', updatedAt: T2 })], updatedAt: T2 });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(conflicts).toContainEqual({ kind: 'place', id: 'a' });
    expect(trip.places[0]?.name).toBe('내 이름');

    const reversed = mergeTrips(theirs, mine);
    expect(reversed.trip.places[0]?.name).toBe('내 이름');
    expect(reversed.conflicts).toContainEqual({ kind: 'place', id: 'a' });
  });

  it('breaks an exact updatedAt tie the same way from both sides (탭끼리 끝없이 주고받지 않게)', () => {
    const mine = makeTrip({ name: '내 여행', places: [place('a', { name: '나', updatedAt: T2 })], updatedAt: T2 });
    const theirs = makeTrip({ name: '남의 여행', places: [place('a', { name: '너', updatedAt: T2 })], updatedAt: T2 });
    const ab = mergeTrips(mine, theirs).trip;
    const ba = mergeTrips(theirs, mine).trip;
    expect(ab.places[0]?.name).toBe(ba.places[0]?.name);
    expect(ab.name).toBe(ba.name);
    expect(sameTripContent(ab, ba)).toBe(true);
  });

  it('merges schedule items and flags conflicts by kind', () => {
    const places = [place('a')];
    const mine = makeTrip({ places, schedule: [item('s1', 'a', { start: '10:00', end: '11:00', updatedAt: T3 })], updatedAt: T3 });
    const theirs = makeTrip({ places, schedule: [item('s1', 'a', { start: '12:00', end: '13:00', updatedAt: T2 }), item('s2', 'a', { start: '15:00', end: '16:00' })], updatedAt: T2 });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(conflicts).toContainEqual({ kind: 'schedule', id: 's1' });
    expect(trip.schedule.find((s) => s.id === 's1')?.start).toBe('10:00');
    expect(trip.schedule.map((s) => s.id).sort()).toEqual(['s1', 's2']);
  });

  it('drops schedule items whose place no longer exists in the merged list', () => {
    const mine = makeTrip({ places: [place('a')], schedule: [item('s1', 'a'), item('orphan', 'gone')], updatedAt: T2 });
    const theirs = makeTrip({ places: [place('a')], updatedAt: T2 });
    expect(mergeTrips(mine, theirs).trip.schedule.map((s) => s.id)).toEqual(['s1']);
  });

  it('flags a top-level conflict and keeps the newer trip fields', () => {
    const mine = makeTrip({ name: '내 여행', updatedAt: T3 });
    const theirs = makeTrip({ name: '다른 여행', updatedAt: T2 });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(conflicts).toContainEqual({ kind: 'trip', id: mine.id });
    expect(trip.name).toBe('내 여행');
    expect(trip.updatedAt).toBe(T3);
    expect(mergeTrips(theirs, mine).trip.name).toBe('내 여행');
  });

  it('does not flag a trip conflict when only updatedAt/rev differ', () => {
    const mine = makeTrip({ updatedAt: T2, rev: 2 });
    const theirs = makeTrip({ updatedAt: T3, rev: 5 });
    const { conflicts } = mergeTrips(mine, theirs);
    expect(conflicts.filter((c) => c.kind === 'trip')).toEqual([]);
  });

  it('merges visits by id and notes by date', () => {
    const visit = (id: string, title: string, updatedAt: string) => visitSchema.parse({ id, date: '2026-11-20', title, updatedAt });
    const note = (date: string, text: string, updatedAt: string) => dayNoteSchema.parse({ date, text, updatedAt });
    const mine = makeTrip({ visits: [visit('v1', '내 방문', T3)], notes: [note('2026-11-20', '내 감상', T3), note('2026-11-21', '둘째 날', T1)], updatedAt: T3 });
    const theirs = makeTrip({ visits: [visit('v1', '남의 방문', T2), visit('v2', '추가', T1)], notes: [note('2026-11-20', '남의 감상', T2)], updatedAt: T2 });
    const { trip, conflicts } = mergeTrips(mine, theirs);
    expect(conflicts).toEqual(expect.arrayContaining([{ kind: 'visit', id: 'v1' }, { kind: 'note', id: '2026-11-20' }]));
    expect(trip.visits.find((v) => v.id === 'v1')?.title).toBe('내 방문');
    expect(trip.visits.map((v) => v.id).sort()).toEqual(['v1', 'v2']);
    expect(trip.notes.find((n) => n.date === '2026-11-20')?.text).toBe('내 감상');
    expect(trip.notes).toHaveLength(2);
  });

  it('does not mutate its inputs', () => {
    const mine = makeTrip({ places: [place('a', { updatedAt: T3 })], updatedAt: T3 });
    const theirs = makeTrip({ places: [place('a', { name: '다름', updatedAt: T2 })], updatedAt: T2 });
    const before = [structuredClone(mine), structuredClone(theirs)];
    mergeTrips(mine, theirs);
    expect([mine, theirs]).toEqual(before);
  });
});
