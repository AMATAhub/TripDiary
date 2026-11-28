import { Blob as NodeBlob } from 'node:buffer';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdbRepository } from '@/data/idbRepository';
import { MemoryRepository } from '@/data/memoryRepository';
import type { Repository } from '@/data/repository';
import { AppStore, type StoreNotice } from '@/data/store';
import { setFaults } from '@/debug/faults';
import { setFakeNow } from '@/platform/clock';
import { SCHEMA_VERSION, type Trip, defaultPreferences, sharedItinerarySchema } from '@/domain/types';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

const NO_FAULTS = { saveFail: false, quotaExceeded: false, delayMs: 0, offline: false, tileFail: false, noGlass: false };

let dbCounter = 0;
const factories: [string, () => Repository][] = [
  ['MemoryRepository', () => new MemoryRepository()],
  ['IdbRepository (fake-indexeddb)', () => new IdbRepository(`store-test-${dbCounter++}-${Math.random().toString(36).slice(2)}`)],
];

async function open(repo: Repository): Promise<{ store: AppStore; notices: StoreNotice[] }> {
  const store = new AppStore(repo);
  const notices: StoreNotice[] = [];
  store.onNotice((notice) => notices.push(notice));
  await store.init();
  return { store, notices };
}

// jsdom의 Blob은 fake-indexeddb의 structuredClone을 통과하지 못해서 Node의 Blob을 써요(테스트 환경 한계).
const blobs = () => ({
  full: new NodeBlob(['full-bytes'], { type: 'image/jpeg' }) as unknown as Blob,
  thumb: new NodeBlob(['thumb'], { type: 'image/jpeg' }) as unknown as Blob,
});

const shared = (token = 'tok-abcd') =>
  sharedItinerarySchema.parse({
    token,
    title: '공유 일정',
    author: { id: 'u1', name: '지우' },
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    timezone: 'Asia/Tokyo',
    month: '2026-11',
    days: 3,
    items: [],
    createdAt: '2026-01-01T00:00:00.000Z',
  });

beforeEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
});
afterEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
  vi.useRealTimers();
  vi.restoreAllMocks();
});

describe.each(factories)('AppStore over %s', (_name, makeRepo) => {
  describe('startup', () => {
    it('starts empty and ready, reporting storage kind and schema-compatible state', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      const state = store.getState();
      expect(state.status).toBe('ready');
      expect(state.trips).toEqual([]);
      expect(state.photos).toEqual([]);
      expect(state.shared).toEqual([]);
      expect(state.preferences).toEqual(defaultPreferences());
      expect(state.save).toBe('idle');
      expect(state.failedWrites).toBe(0);
      expect(state.storage.kind).toBe(repo.kind);
      expect(SCHEMA_VERSION).toBe(2);
    });

    it('goes to the error state with a notice when the repository cannot open', async () => {
      const repo = makeRepo();
      vi.spyOn(repo, 'init').mockRejectedValue(new Error('boom'));
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { store, notices } = await open(repo);
      expect(store.getState().status).toBe('error');
      expect(notices.map((n) => n.kind)).toEqual(['storage-unavailable']);
    });

    it('can swap to a memory repository after a failure', async () => {
      const repo = makeRepo();
      vi.spyOn(repo, 'init').mockRejectedValue(new Error('boom'));
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
      const { store } = await open(repo);
      await store.swapRepository(new MemoryRepository());
      expect(store.getState()).toMatchObject({ status: 'ready', storage: { kind: 'memory', persisted: false } });
    });
  });

  describe('putTrip / updateTrip', () => {
    it('shows the trip immediately (optimistic), saves in the background, and bumps rev and updatedAt', async () => {
      vi.useFakeTimers({ toFake: ['Date'] });
      vi.setSystemTime(new Date('2026-11-14T03:04:05.000Z'));
      const repo = makeRepo();
      const { store } = await open(repo);
      const saved = store.putTrip(makeTrip({ id: 'a', rev: 0 }));
      expect(store.getState().trips.map((t) => t.id)).toEqual(['a']);
      expect(store.getState().save).toBe('saving');
      expect(saved.rev).toBe(1);
      expect(saved.updatedAt).toBe('2026-11-14T03:04:05.000Z');
      await store.flush();
      expect(store.getState().save).toBe('idle');
      expect((await repo.getTrip('a'))?.rev).toBe(1);
      store.updateTrip('a', (t) => ({ ...t, name: '새 이름' }));
      await store.flush();
      expect((await repo.getTrip('a'))?.rev).toBe(2);
      expect((await repo.getTrip('a'))?.name).toBe('새 이름');
    });

    it('stamps updatedAt from the debug clock when a fake time is set', async () => {
      setFakeNow(new Date('2030-01-02T03:04:05.000Z'));
      const { store } = await open(makeRepo());
      const saved = store.putTrip(makeTrip({ id: 'a' }));
      expect(saved.updatedAt.startsWith('2030-01-02T03:04:0')).toBe(true);
      await store.flush();
    });

    it('rejects an invalid trip without touching state or storage', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      expect(() => store.putTrip({ ...makeTrip(), name: '' })).toThrow();
      expect(() => store.putTrip({ ...makeTrip(), startDate: '2026-12-02', endDate: '2026-12-01' })).toThrow();
      expect(() => store.putTrip({ ...makeTrip(), timezone: 'Mars/Base' })).toThrow();
      expect(store.getState().trips).toEqual([]);
      expect(await repo.listTrips()).toEqual([]);
    });

    it('updateTrip on an unknown id does nothing', async () => {
      const { store } = await open(makeRepo());
      expect(store.updateTrip('nope', (t) => t)).toBeUndefined();
    });

    it('persists across a new store on the same repository', async () => {
      const repo = makeRepo();
      const first = (await open(repo)).store;
      first.putTrip(makeTrip({ id: 'keep', name: '남는 여행' }));
      await first.flush();
      const second = (await open(repo)).store;
      expect(second.getState().trips.map((t) => t.name)).toEqual(['남는 여행']);
    });

    it('serialises writes to the same trip so the last edit wins', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a', name: '하나' }));
      store.updateTrip('a', (t) => ({ ...t, name: '둘' }));
      store.updateTrip('a', (t) => ({ ...t, name: '셋' }));
      await store.flush();
      expect((await repo.getTrip('a'))?.name).toBe('셋');
    });
  });

  describe('save failure → rollback', () => {
    beforeEach(() => {
      vi.spyOn(console, 'warn').mockImplementation(() => undefined);
    });

    it('removes a new trip again and tells the user nothing was lost', async () => {
      const repo = makeRepo();
      const { store, notices } = await open(repo);
      setFaults({ saveFail: true });
      store.putTrip(makeTrip({ id: 'new' }));
      expect(store.getState().trips).toHaveLength(1); // 낙관적
      await store.flush();
      expect(store.getState().trips).toEqual([]);
      expect(await repo.listTrips()).toEqual([]);
      expect(notices.map((n) => n.kind)).toEqual(['save-failed']);
      expect(notices[0]?.message).toContain('이전 기록은 그대로예요');
      expect(store.getState()).toMatchObject({ save: 'error', failedWrites: 1 });
    });

    it('restores the previous version of an edited trip', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      const original = store.putTrip(makeTrip({ id: 'a', name: '원래 이름' }));
      await store.flush();
      setFaults({ saveFail: true });
      store.updateTrip('a', (t) => ({ ...t, name: '바꾼 이름' }));
      expect(store.getTrip('a')?.name).toBe('바꾼 이름');
      await store.flush();
      expect(store.getTrip('a')).toEqual(original);
      expect((await repo.getTrip('a'))?.name).toBe('원래 이름');
    });

    it('reports a quota error with its own notice', async () => {
      const { store, notices } = await open(makeRepo());
      setFaults({ quotaExceeded: true });
      store.putTrip(makeTrip({ id: 'a' }));
      await store.flush();
      expect(store.getState().trips).toEqual([]);
      expect(notices.map((n) => n.kind)).toEqual(['quota']);
      expect(notices[0]?.message).toContain('저장 공간');
    });

    it('returns the save status to idle after a later successful write but remembers the failure count', async () => {
      const { store } = await open(makeRepo());
      setFaults({ saveFail: true });
      store.putTrip(makeTrip({ id: 'a' }));
      await store.flush();
      setFaults({ saveFail: false });
      store.putTrip(makeTrip({ id: 'b' }));
      await store.flush();
      expect(store.getState()).toMatchObject({ save: 'idle', failedWrites: 1 });
      expect(store.getState().trips.map((t) => t.id)).toEqual(['b']);
    });

    it('keeps "saving" visible while a delayed write is in flight', async () => {
      const { store } = await open(makeRepo());
      setFaults({ delayMs: 60 });
      store.putTrip(makeTrip({ id: 'a' }));
      await new Promise((resolve) => setTimeout(resolve, 15));
      expect(store.getState().save).toBe('saving');
      await store.flush();
      expect(store.getState().save).toBe('idle');
    });

    it('does not roll back a trip that a newer edit has already replaced, and ends consistent with storage when both fail', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a', name: '저장된 이름' }));
      await store.flush();
      setFaults({ saveFail: true });
      store.updateTrip('a', (t) => ({ ...t, name: '실패할 편집 1' }));
      store.updateTrip('a', (t) => ({ ...t, name: '실패할 편집 2' }));
      await store.flush();
      // 두 저장이 모두 실패했으니 화면도 저장소와 같은 값이어야 해요.
      expect((await repo.getTrip('a'))?.name).toBe('저장된 이름');
      expect(store.getTrip('a')?.name).toBe('저장된 이름');
    });

    it('re-adds a removed trip when the delete fails', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a' }));
      await store.flush();
      setFaults({ saveFail: true });
      store.removeTrip('a');
      expect(store.getState().trips).toEqual([]);
      await store.flush();
      expect(store.getState().trips.map((t) => t.id)).toEqual(['a']);
      expect(await repo.getTrip('a')).toBeDefined();
    });

    it('rolls back preferences, shared itineraries and photo metadata too', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 't' }));
      await store.addPhoto(makePhoto('p1', 't'), blobs());
      setFaults({ saveFail: true });
      store.updatePreferences((p) => ({ ...p, name: '바뀜' }));
      store.putShared(shared());
      store.updatePhoto('p1', { placeId: 'x' });
      await store.flush();
      expect(store.getState().preferences.name).toBe('');
      expect(store.getState().shared).toEqual([]);
      expect(store.getState().photos[0]?.placeId).toBeUndefined();
    });

    it('rejects addPhoto into state and storage on failure', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      setFaults({ saveFail: true });
      await store.addPhoto(makePhoto('p1', 't'), blobs());
      expect(store.getState().photos).toEqual([]);
      expect(await repo.listPhotos()).toEqual([]);
    });
  });

  describe('removeTrip and undo', () => {
    it('removes immediately and undo brings the trip back, in storage as well', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      const trip = store.putTrip(makeTrip({ id: 'a', places: [makePlace('pl')] }));
      await store.flush();
      const undo = store.removeTrip('a');
      expect(store.getState().trips).toEqual([]);
      await store.flush();
      expect(await repo.getTrip('a')).toBeUndefined();
      undo();
      expect(store.getTrip('a')).toEqual(trip);
      await store.flush();
      expect(await repo.getTrip('a')).toEqual(trip);
    });

    it('undo is safe to call twice and works even before the delete reached storage', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a' }));
      await store.flush();
      setFaults({ delayMs: 30 });
      const undo = store.removeTrip('a');
      undo();
      undo();
      expect(store.getState().trips).toHaveLength(1);
      await store.flush();
      expect(await repo.getTrip('a')).toBeDefined();
      expect(store.getState().trips).toHaveLength(1);
    });

    it('removing an unknown trip returns a harmless undo', async () => {
      const { store } = await open(makeRepo());
      const undo = store.removeTrip('missing');
      expect(() => undo()).not.toThrow();
      expect(store.getState().trips).toEqual([]);
    });

    it('keeps photo records when a trip is removed', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a' }));
      await store.addPhoto(makePhoto('p1', 'a'), blobs());
      store.removeTrip('a');
      await store.flush();
      expect(store.getState().photos.map((p) => p.id)).toEqual(['p1']);
      expect((await repo.listPhotos()).map((p) => p.id)).toEqual(['p1']);
    });
  });

  describe('photos', () => {
    it('stores metadata and both blob variants, and reads them back', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      await store.addPhoto(makePhoto('p1', 't'), blobs());
      expect(store.getState().photos.map((p) => p.id)).toEqual(['p1']);
      const full = await store.getPhotoBlob('p1', 'full');
      const thumb = await store.getPhotoBlob('p1', 'thumb');
      expect(await full?.text()).toBe('full-bytes');
      expect(await thumb?.text()).toBe('thumb');
      expect(await store.getPhotoBlob('nope', 'full')).toBeUndefined();
    });

    it('updatePhoto validates and persists, keeping the blobs', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      await store.addPhoto(makePhoto('p1', 't'), blobs());
      store.updatePhoto('p1', { placeId: 'pl', linkSource: 'user' });
      await store.flush();
      expect((await repo.listPhotos())[0]).toMatchObject({ placeId: 'pl', linkSource: 'user' });
      expect(await (await store.getPhotoBlob('p1', 'full'))?.text()).toBe('full-bytes');
      expect(() => store.updatePhoto('p1', { lat: 999 })).toThrow();
      expect(() => store.updatePhoto('missing', { placeId: 'x' })).not.toThrow();
    });

    it('removePhotos hides at once, deletes after the grace period, and can be undone before that', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      await store.addPhoto(makePhoto('p1', 't'), blobs());
      await store.addPhoto(makePhoto('p2', 't'), blobs());

      const undo = store.removePhotos(['p1'], 40);
      expect(store.getState().photos.map((p) => p.id)).toEqual(['p2']);
      expect((await repo.listPhotos()).map((p) => p.id).sort()).toEqual(['p1', 'p2']);
      undo();
      expect(store.getState().photos.map((p) => p.id).sort()).toEqual(['p1', 'p2']);
      await new Promise((resolve) => setTimeout(resolve, 80));
      await store.flush();
      expect((await repo.listPhotos()).map((p) => p.id).sort()).toEqual(['p1', 'p2']);

      store.removePhotos(['p2'], 20);
      await new Promise((resolve) => setTimeout(resolve, 80));
      await store.flush();
      expect((await repo.listPhotos()).map((p) => p.id)).toEqual(['p1']);
      expect(await store.getPhotoBlob('p2', 'full')).toBeUndefined();
    });

    it('removePhotos of unknown ids is a no-op', async () => {
      const { store } = await open(makeRepo());
      expect(() => store.removePhotos(['zzz'])()).not.toThrow();
    });
  });

  describe('preferences and shared itineraries', () => {
    it('persists preferences with an updatedAt stamp', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.updatePreferences((p) => ({ ...p, name: '지우', theme: 'dark' }));
      await store.flush();
      const stored = await repo.getPreferences();
      expect(stored).toMatchObject({ name: '지우', theme: 'dark' });
      expect(stored?.updatedAt).not.toBe('1970-01-01T00:00:00.000Z');
      expect((await open(repo)).store.getState().preferences.name).toBe('지우');
    });

    it('rejects invalid preferences without changing anything', async () => {
      const { store } = await open(makeRepo());
      expect(() => store.updatePreferences((p) => ({ ...p, name: 'x'.repeat(50) }))).toThrow();
      expect(store.getState().preferences.name).toBe('');
    });

    it('put/remove shared with undo', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putShared(shared('tok-1111'));
      store.putShared({ ...shared('tok-1111'), title: '바뀐 제목' });
      await store.flush();
      expect(store.getState().shared).toHaveLength(1);
      expect((await repo.listShared())[0]?.title).toBe('바뀐 제목');
      const undo = store.removeShared('tok-1111');
      await store.flush();
      expect(await repo.listShared()).toEqual([]);
      undo();
      await store.flush();
      expect((await repo.listShared()).map((s) => s.token)).toEqual(['tok-1111']);
      expect(store.removeShared('missing')).toBeInstanceOf(Function);
    });
  });

  describe('invalid stored records', () => {
    it('skips records that fail validation, tells the user, and does not delete them', async () => {
      const repo = makeRepo();
      await repo.init();
      await repo.putTrip(makeTrip({ id: 'good' }));
      await repo.putTrip({ id: 'bad-1', name: '' } as unknown as Trip);
      await repo.putTrip({ ...makeTrip({ id: 'bad-2' }), startDate: '2026-02-30' });
      await repo.putPhoto({ id: 'bad-photo' } as never);
      await repo.putShared({ token: 'x' } as never);
      await repo.putPreferences({ theme: 'neon' } as never);

      const { store, notices } = await open(repo);
      const state = store.getState();
      expect(state.trips.map((t) => t.id)).toEqual(['good']);
      expect(state.photos).toEqual([]);
      expect(state.shared).toEqual([]);
      expect(state.preferences).toEqual(defaultPreferences());
      expect(notices.map((n) => n.kind)).toContain('dropped-invalid');
      expect(notices.find((n) => n.kind === 'dropped-invalid')?.message).toContain('4개');

      // 저장소에는 그대로
      expect((await repo.listTrips()).map((t) => t.id).sort()).toEqual(['bad-1', 'bad-2', 'good']);
      expect(await repo.listPhotos()).toHaveLength(1);
      expect(await repo.listShared()).toHaveLength(1);

      // 다른 여행을 저장해도 건드리지 않아요
      store.putTrip(makeTrip({ id: 'another' }));
      await store.flush();
      expect((await repo.listTrips()).map((t) => t.id).sort()).toEqual(['another', 'bad-1', 'bad-2', 'good']);
    });

    it('fills defaults for older records that lack optional fields', async () => {
      const repo = makeRepo();
      await repo.init();
      const minimal = {
        id: 'old',
        name: '옛 여행',
        destinations: [{ city: '도쿄' }],
        startDate: '2026-01-01',
        endDate: '2026-01-03',
        timezone: 'Asia/Tokyo',
        createdAt: '2026-01-01T00:00:00.000Z',
        updatedAt: '2026-01-01T00:00:00.000Z',
      };
      await repo.putTrip(minimal as unknown as Trip);
      const { store } = await open(repo);
      expect(store.getTrip('old')).toMatchObject({ places: [], schedule: [], archived: false, isSample: false, dayStart: '09:00', rev: 0 });
    });
  });

  describe('importTrips / clearAll', () => {
    it('adds new trips, skips existing ids and invalid ones, and counts them', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a', name: '기존' }));
      await store.flush();
      const result = await store.importTrips([makeTrip({ id: 'a', name: '덮어쓰기 시도' }), makeTrip({ id: 'b' }), { ...makeTrip({ id: 'c' }), name: '' }]);
      expect(result).toEqual({ added: 1, skipped: 2 });
      expect(store.getTrip('a')?.name).toBe('기존');
      expect(store.getState().trips.map((t) => t.id).sort()).toEqual(['a', 'b']);
    });

    it('overwrites by id when asked', async () => {
      const { store } = await open(makeRepo());
      await store.importTrips([makeTrip({ id: 'a', name: '하나' })]);
      const result = await store.importTrips([makeTrip({ id: 'a', name: '둘' })], [], { overwrite: true });
      expect(result).toEqual({ added: 1, skipped: 0 });
      expect(store.getTrip('a')?.name).toBe('둘');
    });

    it('imports valid photos once and ignores duplicates and invalid metadata', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      await store.importTrips([makeTrip({ id: 'a' })], [makePhoto('p1', 'a'), makePhoto('p1', 'a'), { id: 'broken' } as never]);
      expect(store.getState().photos.map((p) => p.id)).toEqual(['p1']);
      await store.importTrips([], [makePhoto('p1', 'a')]);
      expect(store.getState().photos).toHaveLength(1);
    });

    it('rejects and leaves state untouched when storage refuses an import', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      setFaults({ saveFail: true });
      await expect(store.importTrips([makeTrip({ id: 'a' })])).rejects.toThrow();
      expect(store.getState().trips).toEqual([]);
      expect(await repo.listTrips()).toEqual([]);
    });

    it('clearAll empties trips, photos, shared, preferences and storage', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      store.putTrip(makeTrip({ id: 'a' }));
      await store.addPhoto(makePhoto('p1', 'a'), blobs());
      store.putShared(shared());
      store.updatePreferences((p) => ({ ...p, name: '지우' }));
      await store.clearAll();
      expect(store.getState()).toMatchObject({ trips: [], photos: [], shared: [], preferences: defaultPreferences() });
      expect(await repo.listTrips()).toEqual([]);
      expect(await repo.listPhotos()).toEqual([]);
      expect(await repo.listShared()).toEqual([]);
      expect(await store.getPhotoBlob('p1', 'full')).toBeUndefined();
    });

    it('clearAll waits for in-flight writes so nothing is resurrected', async () => {
      const repo = makeRepo();
      const { store } = await open(repo);
      setFaults({ delayMs: 30 });
      store.putTrip(makeTrip({ id: 'slow' }));
      await store.clearAll();
      expect(await repo.listTrips()).toEqual([]);
      expect(store.getState().trips).toEqual([]);
    });
  });

  describe('meta store', () => {
    it('keeps values per key and clears them with clearAll', async () => {
      const repo = makeRepo();
      await repo.init();
      expect(await repo.getMeta('flag')).toBeUndefined();
      await repo.setMeta('flag', true);
      expect(await repo.getMeta('flag')).toBe(true);
      await repo.clearAll();
      expect(await repo.getMeta('flag')).toBeUndefined();
    });
  });

  describe('subscriptions', () => {
    it('notifies subscribers on every change and stops after unsubscribe', async () => {
      const { store } = await open(makeRepo());
      const listener = vi.fn();
      const off = store.subscribe(listener);
      store.putTrip(makeTrip({ id: 'a' }));
      await store.flush();
      expect(listener).toHaveBeenCalled();
      const calls = listener.mock.calls.length;
      off();
      store.putTrip(makeTrip({ id: 'b' }));
      await store.flush();
      expect(listener.mock.calls.length).toBe(calls);
    });
  });
});

describe('record isolation', () => {
  it('MemoryRepository hands out copies, not references', async () => {
    const repo = new MemoryRepository();
    await repo.putTrip(makeTrip({ id: 'a', name: '원본' }));
    const read = await repo.getTrip('a');
    if (read) read.name = '변조';
    expect((await repo.getTrip('a'))?.name).toBe('원본');
    const list = await repo.listTrips();
    list[0]!.name = '또 변조';
    expect((await repo.getTrip('a'))?.name).toBe('원본');
  });
});

describe('IdbRepository specifics', () => {
  it('shares data between two connections to the same database name', async () => {
    const name = `shared-db-${Math.random().toString(36).slice(2)}`;
    const a = new IdbRepository(name);
    const b = new IdbRepository(name);
    await a.init();
    await b.init();
    await a.putTrip(makeTrip({ id: 'x' }));
    expect((await b.getTrip('x'))?.id).toBe('x');
  });

  it('keeps separate databases separate', async () => {
    const a = new IdbRepository(`db-a-${Math.random().toString(36).slice(2)}`);
    const b = new IdbRepository(`db-b-${Math.random().toString(36).slice(2)}`);
    await a.init();
    await b.init();
    await a.putTrip(makeTrip({ id: 'x' }));
    expect(await b.listTrips()).toEqual([]);
  });

  it('throws a storage-unavailable error when used before init', async () => {
    const repo = new IdbRepository(`never-opened-${Math.random().toString(36).slice(2)}`);
    expect(() => repo.listTrips()).toThrow(expect.objectContaining({ name: 'StorageUnavailableError' }));
  });
});

describe('tab sync (BroadcastChannel)', () => {
  it.skipIf(typeof BroadcastChannel === 'undefined')('shows a trip saved in one store in another store on the same database', async () => {
    const name = `sync-db-${Math.random().toString(36).slice(2)}`;
    const { store: first } = await open(new IdbRepository(name));
    const { store: second } = await open(new IdbRepository(name));
    first.putTrip(makeTrip({ id: 'shared-trip', name: '첫 탭에서 만든 여행' }));
    await first.flush();
    await vi.waitFor(() => expect(second.getTrip('shared-trip')?.name).toBe('첫 탭에서 만든 여행'), { timeout: 2000 });

    first.updateTrip('shared-trip', (t) => ({ ...t, name: '고친 이름' }));
    await first.flush();
    await vi.waitFor(() => expect(second.getTrip('shared-trip')?.name).toBe('고친 이름'), { timeout: 2000 });

    first.removeTrip('shared-trip');
    await first.flush();
    await vi.waitFor(() => expect(second.getTrip('shared-trip')).toBeUndefined(), { timeout: 2000 });
  });

  it.skipIf(typeof BroadcastChannel === 'undefined')('mirrors photos, preferences and a full reset', async () => {
    const name = `sync-db2-${Math.random().toString(36).slice(2)}`;
    const { store: first } = await open(new IdbRepository(name));
    const { store: second } = await open(new IdbRepository(name));
    first.putTrip(makeTrip({ id: 't' }));
    await first.addPhoto(makePhoto('p1', 't'), blobs());
    first.updatePreferences((p) => ({ ...p, name: '지우' }));
    await first.flush();
    await vi.waitFor(() => expect(second.getState().photos.map((p) => p.id)).toEqual(['p1']), { timeout: 2000 });
    await vi.waitFor(() => expect(second.getState().preferences.name).toBe('지우'), { timeout: 2000 });
    await first.clearAll();
    await vi.waitFor(() => expect(second.getState().trips).toEqual([]), { timeout: 2000 });
    expect(second.getState().photos).toEqual([]);
  });
});
