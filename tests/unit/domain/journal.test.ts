import { describe, expect, it } from 'vitest';
import { decidePhotoReplay, decidePreferencesReplay, decideTripReplay, isJournalExpired } from '@/domain/journal';
import { defaultPreferences, preferencesSchema, dayNoteSchema } from '@/domain/types';
import { makeItem, makePhoto, makePlace, makeTrip } from '../helpers/factories';

const T1 = '2026-11-01T00:00:00.000Z';
const T2 = '2026-11-02T00:00:00.000Z';
const T3 = '2026-11-03T00:00:00.000Z';

const note = (date: string, text: string, updatedAt: string) => dayNoteSchema.parse({ date, text, updatedAt });

describe('isJournalExpired', () => {
  it('keeps records younger than the tombstone TTL and drops older or unreadable ones', () => {
    expect(isJournalExpired('2026-11-01T00:00:00.000Z', '2026-11-15T00:00:00.000Z')).toBe(false);
    expect(isJournalExpired('2026-08-01T00:00:00.000Z', '2026-11-15T00:00:00.000Z')).toBe(true);
    expect(isJournalExpired('not-a-date', '2026-11-15T00:00:00.000Z')).toBe(true);
  });
});

describe('decideTripReplay (put)', () => {
  it('puts a trip that this tab created and never committed', () => {
    const mine = makeTrip({ id: 'new', rev: 1, updatedAt: T2 });
    expect(decideTripReplay({ op: 'put', value: mine, baseRev: null }, undefined)).toEqual({ action: 'put', value: mine });
  });

  it('does not resurrect a trip that existed when recorded but was deleted elsewhere since', () => {
    const mine = makeTrip({ rev: 4, updatedAt: T2 });
    expect(decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, undefined)).toEqual({ action: 'skip', reason: 'deleted-elsewhere' });
  });

  it('skips when the exact recorded version is already stored (the write committed before the tab closed)', () => {
    const mine = makeTrip({ name: '저장됨', rev: 4, updatedAt: T2 });
    expect(decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, structuredClone(mine))).toEqual({ action: 'skip', reason: 'committed' });
  });

  it('applies the pending change when storage still holds the base version', () => {
    const base = makeTrip({ name: '이전', rev: 3, updatedAt: T1 });
    const mine = { ...base, name: '닫기 직전', notes: [note('2026-11-20', '감상', T2)], rev: 4, updatedAt: T2 };
    const decision = decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, base);
    expect(decision.action).toBe('put');
    if (decision.action !== 'put') return;
    expect(decision.value.name).toBe('닫기 직전');
    expect(decision.value.notes.map((n) => n.text)).toEqual(['감상']);
    expect(decision.value.rev).toBeGreaterThan(base.rev);
  });

  it('never overwrites a newer version committed by another tab: newer top fields win, my newer items are merged in', () => {
    const mine = makeTrip({ name: 'A 탭', notes: [note('2026-11-20', 'A 메모', T2)], rev: 4, updatedAt: T2 });
    const stored = makeTrip({ name: 'B 탭', rev: 4, updatedAt: T3 });
    const decision = decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, stored);
    expect(decision.action).toBe('put');
    if (decision.action !== 'put') return;
    expect(decision.value.name).toBe('B 탭');
    expect(decision.value.notes.map((n) => n.text)).toEqual(['A 메모']);
    expect(decision.value.rev).toBe(5);
  });

  it('respects tombstones from the other tab: an item deleted there after my edit stays deleted', () => {
    const mine = makeTrip({ places: [makePlace('a', { updatedAt: T1 }), makePlace('b', { updatedAt: T1 })], schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00', { updatedAt: T1 })], rev: 4, updatedAt: T2 });
    const stored = makeTrip({ places: [makePlace('b', { updatedAt: T1 })], deleted: { places: { a: T3 }, schedule: { s1: T3 }, visits: {}, notes: {}, expenses: {}, packing: {} }, rev: 4, updatedAt: T3 });
    const decision = decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, stored);
    // 합친 결과가 저장본과 같으면 아무것도 쓰지 않아요
    expect(decision).toEqual({ action: 'skip', reason: 'newer-stored' });
  });

  it('respects my own tombstones: an item I deleted is removed from the stored copy', () => {
    const stored = makeTrip({ places: [makePlace('a', { updatedAt: T1 }), makePlace('b', { updatedAt: T1 })], rev: 3, updatedAt: T1 });
    const mine = makeTrip({ places: [makePlace('b', { updatedAt: T1 })], deleted: { places: { a: T2 }, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: {} }, rev: 4, updatedAt: T2 });
    const decision = decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, stored);
    expect(decision.action).toBe('put');
    if (decision.action !== 'put') return;
    expect(decision.value.places.map((p) => p.id)).toEqual(['b']);
    expect(decision.value.deleted?.places).toEqual({ a: T2 });
  });

  it('keeps an item another tab edited after my deletion (edit after delete survives)', () => {
    const stored = makeTrip({ places: [makePlace('a', { name: '다시 고침', updatedAt: T3 })], rev: 5, updatedAt: T3 });
    const mine = makeTrip({ places: [], deleted: { places: { a: T2 }, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: {} }, rev: 4, updatedAt: T2 });
    // 다른 탭의 "지운 뒤 다시 고침"이 이겨서 저장본이 이미 정답이에요 → 쓰지 않아요
    expect(decideTripReplay({ op: 'put', value: mine, baseRev: 3 }, stored)).toEqual({ action: 'skip', reason: 'newer-stored' });
  });
});

describe('decideTripReplay (delete)', () => {
  it('deletes when the stored trip was not edited after the deletion', () => {
    expect(decideTripReplay({ op: 'delete', at: T2 }, makeTrip({ updatedAt: T1 }))).toEqual({ action: 'delete' });
  });
  it('keeps a trip another tab edited after the deletion', () => {
    expect(decideTripReplay({ op: 'delete', at: T2 }, makeTrip({ updatedAt: T3 }))).toEqual({ action: 'skip', reason: 'newer-stored' });
  });
  it('does nothing when it is already gone', () => {
    expect(decideTripReplay({ op: 'delete', at: T2 }, undefined)).toEqual({ action: 'skip', reason: 'committed' });
  });
});

describe('decidePreferencesReplay', () => {
  const prefs = (name: string, updatedAt: string) => preferencesSchema.parse({ ...defaultPreferences(), name, updatedAt });
  it('puts when nothing is stored or the stored copy is older', () => {
    expect(decidePreferencesReplay(prefs('나', T2), undefined).action).toBe('put');
    expect(decidePreferencesReplay(prefs('나', T2), prefs('옛', T1))).toEqual({ action: 'put', value: prefs('나', T2) });
  });
  it('skips when the same or a newer copy is stored', () => {
    expect(decidePreferencesReplay(prefs('나', T2), prefs('나', T2))).toEqual({ action: 'skip', reason: 'committed' });
    expect(decidePreferencesReplay(prefs('나', T2), prefs('다른 탭', T3))).toEqual({ action: 'skip', reason: 'newer-stored' });
  });
});

describe('decidePhotoReplay (compare-and-set)', () => {
  const base = makePhoto('p1', 't1');
  const mine = { ...base, note: '닫기 직전 메모' };
  it('puts when storage still holds the base', () => {
    expect(decidePhotoReplay(mine, base, structuredClone(base))).toEqual({ action: 'put', value: mine });
  });
  it('skips when already stored', () => {
    expect(decidePhotoReplay(mine, base, structuredClone(mine))).toEqual({ action: 'skip', reason: 'committed' });
  });
  it('skips when another tab changed the photo since', () => {
    expect(decidePhotoReplay(mine, base, { ...base, note: '다른 탭 메모' })).toEqual({ action: 'skip', reason: 'changed-elsewhere' });
  });
  it('never creates photo info without its file (photo missing or base unknown)', () => {
    expect(decidePhotoReplay(mine, base, undefined)).toEqual({ action: 'skip', reason: 'missing' });
    expect(decidePhotoReplay(mine, null, base)).toEqual({ action: 'skip', reason: 'changed-elsewhere' });
  });
});
