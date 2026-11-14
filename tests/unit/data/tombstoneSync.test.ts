/**
 * 탭 동기화에서 지운 항목이 되살아나지 않는지: 같은 fake-indexeddb DB와 BroadcastChannel을 쓰는 두 AppStore(= 두 탭).
 * 두 탭이 서로의 저장을 보기 전에 같은 여행을 고치는 "동시 편집"을 만들어요.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdbRepository } from '@/data/idbRepository';
import { AppStore } from '@/data/store';
import { setFaults } from '@/debug/faults';
import { setFakeNow } from '@/platform/clock';
import { type Trip, tripSchema, visitSchema } from '@/domain/types';
import { makeItem, makePlace, makeTrip } from '../helpers/factories';

const NO_FAULTS = { saveFail: false, quotaExceeded: false, delayMs: 0, offline: false, tileFail: false, noGlass: false };
const HOUR = 3_600_000;
const BASE = Date.parse('2026-11-10T09:00:00.000Z');

async function twoTabs(trip: Trip) {
  const name = `tomb-sync-${Math.random().toString(36).slice(2)}`;
  const repo = new IdbRepository(name);
  const a = new AppStore(repo);
  await a.init();
  a.putTrip(trip);
  await a.flush();
  const b = new AppStore(new IdbRepository(name));
  await b.init();
  expect(b.getTrip(trip.id)).toBeDefined();
  return { a, b, repo };
}

function start(): Trip {
  return makeTrip({
    id: 'tab-trip',
    places: [makePlace('a', { name: '기요미즈데라' }), makePlace('b', { name: '니시키 시장' })],
    schedule: [makeItem('s1', 'a', '2026-11-20', '09:00', '10:00'), makeItem('s2', 'b', '2026-11-20', '11:00', '12:00')],
    visits: [visitSchema.parse({ id: 'v1', date: '2026-11-20', title: '카페', updatedAt: '2026-01-01T00:00:00.000Z' })],
  });
}

const at = (hours: number) => setFakeNow(new Date(BASE + hours * HOUR));
const placeIds = (trip: Trip | undefined) => (trip?.places ?? []).map((p) => p.id).sort();

async function settle(a: AppStore, b: AppStore, check: (trip: Trip | undefined) => void, repo: IdbRepository) {
  await vi.waitFor(
    async () => {
      await a.flush();
      await b.flush();
      check(a.getTrip('tab-trip'));
      check(b.getTrip('tab-trip'));
      const stored = tripSchema.safeParse(await repo.getTrip('tab-trip'));
      expect(stored.success).toBe(true);
      check(stored.success ? stored.data : undefined);
    },
    { timeout: 3000, interval: 30 },
  );
}

beforeEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
});
afterEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
});

describe.skipIf(typeof BroadcastChannel === 'undefined')('tab sync keeps deletions (AppStore × 2, same IndexedDB)', () => {
  it('a place deleted in tab A while tab B edits the trip does not come back in either tab or in storage', async () => {
    const { a, b, repo } = await twoTabs(start());
    at(1);
    a.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.filter((p) => p.id !== 'a'), schedule: t.schedule.filter((s) => s.placeId !== 'a') }));
    at(2);
    // B는 A의 저장을 아직 못 봤어요 (같은 틱) → B의 저장이 A의 저장을 덮어써요
    b.updateTrip('tab-trip', (t) => ({ ...t, name: 'B에서 바꾼 이름' }));
    await settle(
      a,
      b,
      (trip) => {
        expect(placeIds(trip)).toEqual(['b']);
        expect(trip?.schedule.map((s) => s.id)).toEqual(['s2']);
        expect(trip?.name).toBe('B에서 바꾼 이름');
        expect(trip?.deleted?.places.a).toBeDefined();
      },
      repo,
    );
  });

  it('the same race in the other order (B saves first, A deletes after) also keeps the deletion', async () => {
    const { a, b, repo } = await twoTabs(start());
    at(1);
    // (여행 이름 같은 여행 필드는 항목 단위가 아니라 더 나중에 저장한 쪽을 따라요 → 여기서는 장소를 고쳐요)
    b.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.map((p) => (p.id === 'a' ? { ...p, name: 'B 먼저', updatedAt: new Date(BASE + HOUR).toISOString() } : p)) }));
    at(2);
    a.updateTrip('tab-trip', (t) => ({ ...t, visits: [] }));
    await settle(
      a,
      b,
      (trip) => {
        expect(trip?.visits).toEqual([]);
        expect(trip?.places.find((p) => p.id === 'a')?.name).toBe('B 먼저');
      },
      repo,
    );
  });

  it('edit after delete wins across tabs; delete after edit wins across tabs', async () => {
    const first = await twoTabs(start());
    at(1);
    first.a.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.filter((p) => p.id !== 'b'), schedule: t.schedule.filter((s) => s.placeId !== 'b') }));
    at(2);
    first.b.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.map((p) => (p.id === 'b' ? { ...p, name: '나중에 고침', updatedAt: new Date(BASE + 2 * HOUR).toISOString() } : p)) }));
    await settle(first.a, first.b, (trip) => expect(trip?.places.find((p) => p.id === 'b')?.name).toBe('나중에 고침'), first.repo);

    const second = await twoTabs({ ...start(), id: 'tab-trip' });
    at(3);
    second.b.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.map((p) => (p.id === 'b' ? { ...p, name: '먼저 고침', updatedAt: new Date(BASE + 3 * HOUR).toISOString() } : p)) }));
    at(4);
    second.a.updateTrip('tab-trip', (t) => ({ ...t, places: t.places.filter((p) => p.id !== 'b'), schedule: t.schedule.filter((s) => s.placeId !== 'b') }));
    await settle(second.a, second.b, (trip) => expect(placeIds(trip)).toEqual(['a']), second.repo);
  });

  it('undo in tab A brings the item back in tab B even though B already received the tombstone', async () => {
    const { a, b, repo } = await twoTabs(start());
    at(1);
    const before = a.getTrip('tab-trip') as Trip;
    const removed = before.visits[0];
    a.updateTrip('tab-trip', (t) => ({ ...t, visits: [] }));
    await settle(a, b, (trip) => expect(trip?.visits).toEqual([]), repo);
    at(2);
    a.updateTrip('tab-trip', (t) => ({ ...t, visits: removed ? [...t.visits, removed] : t.visits }));
    at(3);
    b.updateTrip('tab-trip', (t) => ({ ...t, name: 'B도 고침' })); // B는 아직 표식을 가진 채로 저장해요
    await settle(
      a,
      b,
      (trip) => {
        expect(trip?.visits.map((v) => v.id)).toEqual(['v1']);
        expect(trip?.deleted?.visits.v1).toBeUndefined();
        expect(trip?.name).toBe('B도 고침');
      },
      repo,
    );
  });

  it('a delete in both tabs converges without endless re-saving', async () => {
    const { a, b, repo } = await twoTabs(start());
    at(1);
    a.updateTrip('tab-trip', (t) => ({ ...t, notes: [], visits: [] }));
    at(2);
    b.updateTrip('tab-trip', (t) => ({ ...t, visits: [] }));
    await settle(a, b, (trip) => expect(trip?.visits).toEqual([]), repo);
    const rev = (await repo.getTrip('tab-trip'))?.rev;
    await new Promise((resolve) => setTimeout(resolve, 200));
    await a.flush();
    await b.flush();
    expect((await repo.getTrip('tab-trip'))?.rev).toBe(rev);
  });
});
