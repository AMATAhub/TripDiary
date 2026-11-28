import { IDBFactory } from 'fake-indexeddb';
import { Blob as NodeBlob } from 'node:buffer';
import { describe, expect, it } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import {
  LEGACY_MIGRATED_KEY,
  LEGACY_MIGRATION_MESSAGES,
  type LegacyStorageLike,
  migrateLegacyData,
  openLegacyPhotoDb,
} from '@/data/migrations/legacyLocalStorage';
import type { Trip } from '@/domain/types';

const NOW = new Date('2026-11-14T03:00:00.000Z');
const USER = 'user:0b6f2a8e-6b39-4c4e-9a35-2f7d2a1c9e10';

class FakeStorage implements LegacyStorageLike {
  constructor(private readonly map = new Map<string, string>()) {}
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  snapshot() {
    return JSON.stringify([...this.map.entries()]);
  }
}

function legacyTrip(id: string, name: string, extra: Record<string, unknown> = {}) {
  return {
    id,
    name,
    cities: ['교토'],
    startDate: '2026-10-01',
    endDate: '2026-10-03',
    timezone: 'Asia/Tokyo',
    status: 'completed',
    companion: '혼자',
    mode: 'WALK',
    pace: 'balanced',
    dayStart: '09:00',
    dayEnd: '18:00',
    places: [{ id: 'p1', name: '기요미즈데라', city: '교토', country: '일본', lat: 34.99, lng: 135.78, timezone: 'Asia/Tokyo', category: '문화', provider: 'manual', duration: 90, priority: 3 }],
    items: [{ id: 'i1', placeId: 'p1', date: '2026-10-01', time: '10:00', duration: 90, travelMinutes: 0, travelSource: 'none', locked: true, note: '', reason: '', order: 0 }],
    visits: [],
    routes: [],
    dayNotes: { '2026-10-01': '좋았다' },
    ...extra,
  };
}

function envelope(state: Record<string, unknown>) {
  return JSON.stringify({ state: { version: 1, bookmarks: [], notifications: [], blockedAuthors: [], preferences: { nickname: '민지', style: '느긋한 산책', cloudSync: false, notifications: true, quietStart: '22:00', quietEnd: '08:00', matchDistance: null, matchMinutes: 90 }, photos: [], ...state }, pending: false, revision: 3, writerId: 'w', changeId: 'c' });
}

function photoRecord(id: string, tripId: string, extra: Record<string, unknown> = {}) {
  return { id, tripId, hash: `hash-${id}`, name: `${id}.jpg`, mime: 'image/jpeg', size: 3, date: '2026-10-01', time: '10:30', note: '', metadata: { confidence: 'high', evidence: [] }, itemId: 'i1', ...extra };
}

async function seedLegacyPhotos(factory: IDBFactory, entries: Record<string, Blob>): Promise<void> {
  await new Promise<void>((resolve, reject) => {
    const request = factory.open('keyval-store');
    request.onupgradeneeded = () => request.result.createObjectStore('keyval');
    request.onsuccess = () => {
      const db = request.result;
      const tx = db.transaction('keyval', 'readwrite');
      for (const [key, blob] of Object.entries(entries)) tx.objectStore('keyval').put(blob, key);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => reject(tx.error);
    };
    request.onerror = () => reject(request.error);
  });
}

async function legacyKeys(factory: IDBFactory): Promise<string[]> {
  const db = await openLegacyPhotoDb(factory);
  if (!db) return [];
  const keys = await new Promise<string[]>((resolve) => {
    const request = db.transaction('keyval').objectStore('keyval').getAllKeys();
    request.onsuccess = () => resolve(request.result.map(String));
  });
  db.close();
  return keys;
}

async function freshStore(repo = new MemoryRepository()): Promise<AppStore> {
  const store = new AppStore(repo);
  await store.init();
  return store;
}

// jsdom의 Blob은 fake-indexeddb의 structuredClone을 통과하지 못해서 Node Blob을 써요 (브라우저에서는 그냥 Blob).
const jpeg = () => new NodeBlob([new Uint8Array([0xff, 0xd8, 0xff])], { type: 'image/jpeg' }) as unknown as Blob;
const thumbnail = async () => ({ thumb: new Blob(['t'], { type: 'image/jpeg' }), width: 1600, height: 1200 });

describe('migrateLegacyData', () => {
  it('moves trips and photos from all scopes, skips untouched samples, keeps the source intact, runs once', async () => {
    const storage = new FakeStorage(
      new Map([
        ['ttotteona:v1:demo', envelope({ trips: [legacyTrip('demo-kyoto', '샘플 교토'), legacyTrip('demo-kyoto-memory', '샘플 추억', { id: 'demo-kyoto-memory' })] })],
        [`ttotteona:v1:${USER}`, envelope({ trips: [legacyTrip('trip-a', '내 교토'), legacyTrip('trip-b', '내 오사카')], photos: [photoRecord('ph1', 'trip-a', { cover: true, note: '노을' }), photoRecord('ph2', 'trip-a'), photoRecord('ph3', 'trip-b')] })],
        ['ttotteona:v1:guest', envelope({ trips: [legacyTrip('trip-a', '내 교토 (중복)')] })],
        ['ttotteona:permission-history:v1', JSON.stringify({ location: 'revoked', photos: 'granted' })],
        ['unrelated', 'x'],
      ]),
    );
    const factory = new IDBFactory();
    await seedLegacyPhotos(factory, { [`photo:${USER}:ph1`]: jpeg(), [`photo:${USER}:ph2`]: jpeg() });
    const before = storage.snapshot();
    const keysBefore = await legacyKeys(factory);

    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: thumbnail });

    expect(result.status).toBe('migrated');
    expect(result.scopes).toEqual([USER, 'guest', 'demo']);
    expect(result).toMatchObject({ tripsImported: 2, samplesSkipped: 2, photosCopied: 2, photosMissing: 1, photosFailed: 0, preferencesMigrated: true, legacyHadEmptyJournal: false });
    expect(result.message).toContain('여행 2개와 사진 2장을 옮겼어요');

    const trips = store.getState().trips;
    expect(trips.map((trip) => trip.id).sort()).toEqual(['trip-a', 'trip-b']);
    const a = trips.find((trip) => trip.id === 'trip-a') as Trip;
    expect(a.name).toBe('내 교토');
    expect(a.cover).toBe('photo:ph1');
    expect(a.schedule[0]?.fixed).toBe(true);
    expect(store.getState().photos.find((photo) => photo.id === 'ph1')?.note).toBe('노을');
    expect(a.notes.some((n) => n.text.includes('노을'))).toBe(false);
    expect(store.getState().photos.map((photo) => photo.id).sort()).toEqual(['ph1', 'ph2']);
    expect(store.getState().photos[0]).toMatchObject({ width: 1600, height: 1200, placeId: 'p1' });
    expect(await store.getPhotoBlob('ph1', 'thumb')).toBeDefined();
    expect(store.getState().preferences.name).toBe('민지');
    expect(store.getState().preferences.notifications.enabled).toBe(true);
    expect(store.getState().preferences.permissions.location).toBe('denied');

    // 원본은 그대로
    expect(storage.snapshot()).toBe(before);
    expect(await legacyKeys(factory)).toEqual(keysBefore);
    expect(await store.repository.getMeta(LEGACY_MIGRATED_KEY)).toBeTruthy();

    // 두 번째 실행은 아무것도 하지 않아요
    const again = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: thumbnail });
    expect(again.status).toBe('already-done');
    expect(store.getState().trips).toHaveLength(2);
  });

  it('keeps a sample trip the user attached photos to, still marked as sample', async () => {
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [legacyTrip('demo-kyoto', '샘플 교토')], photos: [photoRecord('ph9', 'demo-kyoto')] })]]));
    const factory = new IDBFactory();
    await seedLegacyPhotos(factory, { 'photo:demo:ph9': jpeg() });
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: async () => null });
    expect(result).toMatchObject({ status: 'migrated', tripsImported: 1, samplesSkipped: 0, photosCopied: 1, photosWithoutThumbnail: 1 });
    expect(store.getState().trips[0]?.isSample).toBe(true);
    // 미리보기를 못 만들면 원본을 미리보기로 써요
    expect(await store.getPhotoBlob('ph9', 'thumb')).toBeDefined();
  });

  it('ignores non-image or empty values in the legacy photo DB', async () => {
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [legacyTrip('trip-a', '내 교토')], photos: [photoRecord('ph1', 'trip-a'), photoRecord('ph2', 'trip-a')] })]]));
    const factory = new IDBFactory();
    await seedLegacyPhotos(factory, {
      'photo:demo:ph1': new NodeBlob(['<script>'], { type: 'text/html' }) as unknown as Blob,
      'photo:demo:ph2': new NodeBlob([], { type: 'image/jpeg' }) as unknown as Blob,
    });
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: thumbnail });
    expect(result).toMatchObject({ status: 'migrated', tripsImported: 1, photosCopied: 0, photosMissing: 2 });
    expect(store.getState().photos).toHaveLength(0);
  });

  it('reports nothing to migrate and does not create the legacy photo DB', async () => {
    const factory = new IDBFactory();
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: new FakeStorage(), indexedDB: factory, now: () => NOW });
    expect(result.status).toBe('nothing-to-migrate');
    expect(result.message).toBe('');
    expect(await openLegacyPhotoDb(factory)).toBeNull();
    expect((await factory.databases()).map((db) => db.name)).not.toContain('keyval-store');
    expect(await store.repository.getMeta(LEGACY_MIGRATED_KEY)).toBeUndefined();
  });

  it('works without any storage access', async () => {
    const store = await freshStore();
    expect((await migrateLegacyData(store, { localStorage: null, indexedDB: null })).status).toBe('nothing-to-migrate');
  });

  it('flags an empty legacy journal so the caller can skip the first-run sample', async () => {
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [] })]])), indexedDB: null, now: () => NOW });
    expect(result).toMatchObject({ status: 'migrated', tripsImported: 0, legacyHadEmptyJournal: true, message: '' });
  });

  it('fails without a marker and leaves the source untouched when the store cannot save', async () => {
    class FailingRepository extends MemoryRepository {
      override async putTrip(): Promise<void> {
        throw new Error('disk full');
      }
    }
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [legacyTrip('trip-a', '내 교토')] })]]));
    const before = storage.snapshot();
    const store = await freshStore(new FailingRepository());
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: null, now: () => NOW });
    expect(result.status).toBe('failed');
    expect(result.message).toBe(LEGACY_MIGRATION_MESSAGES.failed);
    expect(result.message).toBe('이전 기록을 옮기지 못했어요. 원래 기록은 그대로 남아 있어요.');
    expect(await store.repository.getMeta(LEGACY_MIGRATED_KEY)).toBeUndefined();
    expect(storage.snapshot()).toBe(before);
  });

  it('reports partial when a photo cannot be saved, and retries only that next time', async () => {
    let failPhotos = true;
    class FlakyRepository extends MemoryRepository {
      override async putPhoto(...args: Parameters<MemoryRepository['putPhoto']>): Promise<void> {
        if (failPhotos) throw new Error('QuotaExceededError');
        return super.putPhoto(...args);
      }
    }
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [legacyTrip('trip-a', '내 교토')], photos: [photoRecord('ph1', 'trip-a')] })]]));
    const factory = new IDBFactory();
    await seedLegacyPhotos(factory, { 'photo:demo:ph1': jpeg() });
    const store = await freshStore(new FlakyRepository());
    const first = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: thumbnail });
    expect(first).toMatchObject({ status: 'partial', tripsImported: 1, photosFailed: 1 });
    expect(first.message).toContain('원래 기록은 그대로');
    expect(await store.repository.getMeta(LEGACY_MIGRATED_KEY)).toBeUndefined();

    failPhotos = false;
    const second = await migrateLegacyData(store, { localStorage: storage, indexedDB: factory, now: () => NOW, makeThumbnail: thumbnail });
    expect(second).toMatchObject({ status: 'migrated', tripsImported: 0, tripsAlreadyPresent: 1, photosCopied: 1 });
    expect(store.getState().trips).toHaveLength(1);
    expect(await store.repository.getMeta(LEGACY_MIGRATED_KEY)).toBeTruthy();
  });

  it('treats unreadable envelopes as failure without touching anything', async () => {
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', '{broken']]));
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: null, now: () => NOW });
    expect(result.status).toBe('failed');
    expect(result.skipped[0]?.what).toContain('demo');
    expect(store.getState().trips).toHaveLength(0);
  });

  it('accepts a bare legacy state (no envelope) and skips a broken scope next to a good one', async () => {
    const storage = new FakeStorage(
      new Map([
        ['ttotteona:v1:demo', JSON.stringify({ version: 1, trips: [legacyTrip('trip-z', '봉투 없는 기록')], photos: [] })],
        ['ttotteona:v1:guest', 'null'],
      ]),
    );
    const store = await freshStore();
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: null, now: () => NOW });
    expect(result).toMatchObject({ status: 'migrated', tripsImported: 1 });
    expect(result.skipped).toHaveLength(1);
  });

  it('does not override preferences the user already set in the new app', async () => {
    const store = await freshStore();
    store.updatePreferences((p) => ({ ...p, name: '새 이름' }));
    await store.flush();
    const storage = new FakeStorage(new Map([['ttotteona:v1:demo', envelope({ trips: [legacyTrip('trip-a', '내 교토')] })]]));
    const result = await migrateLegacyData(store, { localStorage: storage, indexedDB: null, now: () => NOW });
    expect(result.preferencesMigrated).toBe(false);
    expect(store.getState().preferences.name).toBe('새 이름');
  });
});
