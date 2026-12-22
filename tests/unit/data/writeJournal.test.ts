import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { IdbRepository } from '@/data/idbRepository';
import { JOURNAL_PREFIX, JOURNAL_RESET_KEY, MAX_ENTRY_CHARS, type TabLocks, WriteJournal } from '@/data/journal';
import { MemoryRepository } from '@/data/memoryRepository';
import type { PhotoBlobs, Repository } from '@/data/repository';
import { AppStore } from '@/data/store';
import { setFaults } from '@/debug/faults';
import { type PhotoMeta, type Preferences, type SharedItinerary, type Trip } from '@/domain/types';
import { setFakeNow } from '@/platform/clock';
import { makePhoto, makePlace, makeTrip } from '../helpers/factories';

const NO_FAULTS = { saveFail: false, quotaExceeded: false, delayMs: 0, offline: false, tileFail: false, noGlass: false };

/** localStorage 대신 쓰는 메모리 Storage (테스트마다 새로) */
class MemStorage implements Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'> {
  map = new Map<string, string>();
  failWrites = false;
  get length() {
    return this.map.size;
  }
  key(index: number) {
    return [...this.map.keys()][index] ?? null;
  }
  getItem(key: string) {
    return this.map.get(key) ?? null;
  }
  setItem(key: string, value: string) {
    if (this.failWrites) throw new DOMException('full', 'QuotaExceededError');
    this.map.set(key, value);
  }
  removeItem(key: string) {
    this.map.delete(key);
  }
  journalKeys() {
    return [...this.map.keys()].filter((key) => key.startsWith(JOURNAL_PREFIX));
  }
}

/** 쓰기를 멈출 수 있는 저장소: frozen이면 쓰기가 끝나지 않아요 (= 쓰는 중에 탭이 닫힘) */
class FreezableRepository implements Repository {
  frozen = false;
  /** true면 쓰기마다 release()를 기다려요 */
  stepping = false;
  private waiting: (() => void)[] = [];
  private credits = 0;
  constructor(private readonly inner: Repository) {}
  putPhotoBlob(...args: Parameters<Repository['putPhotoBlob']>): Promise<void> {
    return this.gate(() => this.inner.putPhotoBlob(...args));
  }
  get kind() {
    return this.inner.kind;
  }
  /** 쓰기 하나를 보내요 (아직 도착하지 않았으면 도착하는 대로) */
  release(): void {
    const next = this.waiting.shift();
    if (next) next();
    else this.credits += 1;
  }
  private gate<T>(run: () => Promise<T>): Promise<T> {
    if (this.frozen) return new Promise<T>(() => undefined);
    if (this.stepping) {
      if (this.credits > 0) {
        this.credits -= 1;
        return run();
      }
      return new Promise<void>((resolve) => this.waiting.push(resolve)).then(run);
    }
    return run();
  }
  init() {
    return this.inner.init();
  }
  listTrips() {
    return this.inner.listTrips();
  }
  getTrip(id: string) {
    return this.inner.getTrip(id);
  }
  putTrip(trip: Trip) {
    return this.gate(() => this.inner.putTrip(trip));
  }
  deleteTrip(id: string) {
    return this.gate(() => this.inner.deleteTrip(id));
  }
  listPhotos() {
    return this.inner.listPhotos();
  }
  putPhoto(meta: PhotoMeta, blobs?: PhotoBlobs) {
    return this.gate(() => this.inner.putPhoto(meta, blobs));
  }
  getPhotoBlob(id: string, variant: 'full' | 'thumb') {
    return this.inner.getPhotoBlob(id, variant);
  }
  deletePhoto(id: string) {
    return this.gate(() => this.inner.deletePhoto(id));
  }
  getPreferences() {
    return this.inner.getPreferences();
  }
  putPreferences(preferences: Preferences) {
    return this.gate(() => this.inner.putPreferences(preferences));
  }
  listShared() {
    return this.inner.listShared();
  }
  putShared(shared: SharedItinerary) {
    return this.gate(() => this.inner.putShared(shared));
  }
  deleteShared(token: string) {
    return this.gate(() => this.inner.deleteShared(token));
  }
  getMeta<T>(key: string) {
    return this.inner.getMeta<T>(key);
  }
  setMeta(key: string, value: unknown) {
    return this.inner.setMeta(key, value);
  }
  clearAll() {
    return this.inner.clearAll();
  }
}

let counter = 0;
let dbName = '';
let storage: MemStorage;

/** 한 탭: 같은 DB 이름 + 같은 localStorage, 탭마다 다른 id */
async function openTab(tab: string, locks: TabLocks | null = null): Promise<{ store: AppStore; repo: FreezableRepository; journal: WriteJournal }> {
  const repo = new FreezableRepository(new IdbRepository(dbName));
  const journal = new WriteJournal(storage, locks, tab);
  const store = new AppStore(repo, { journal });
  await store.init();
  return { store, repo, journal };
}

async function stored(id: string): Promise<Trip | undefined> {
  const repo = new IdbRepository(dbName);
  await repo.init();
  return repo.getTrip(id);
}

async function seedTrips(...trips: Trip[]): Promise<void> {
  const repo = new IdbRepository(dbName);
  await repo.init();
  for (const trip of trips) await repo.putTrip(trip);
}

beforeEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
  dbName = `journal-test-${counter++}-${Math.random().toString(36).slice(2)}`;
  storage = new MemStorage();
});
afterEach(() => {
  setFaults(NO_FAULTS);
  setFakeNow(null);
});

describe('기록 남기기와 지우기', () => {
  it('쓰기를 큐에 넣는 순간 마지막 모습을 동기로 남기고, 저장이 끝나면 지워요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const { store } = await openTab('A');
    store.updateTrip('t1', (t) => ({ ...t, name: '바꿈' }));
    const keys = storage.journalKeys();
    expect(keys).toEqual([`${JOURNAL_PREFIX}A:trip:t1`]);
    const entry = JSON.parse(storage.getItem(keys[0] ?? '') ?? '{}') as { value: Trip; base: unknown; op: string };
    expect(entry.op).toBe('put');
    expect(entry.value.name).toBe('바꿈');
    expect(entry.base).toBe(0);
    await store.flush();
    expect(storage.journalKeys()).toEqual([]);
    expect((await stored('t1'))?.name).toBe('바꿈');
  });

  it('같은 항목을 여러 번 고치면 마지막 하나만 남아요', async () => {
    await seedTrips(makeTrip({ id: 't1' }));
    const { store, repo } = await openTab('A');
    repo.frozen = true;
    store.updateTrip('t1', (t) => ({ ...t, name: '하나' }));
    store.updateTrip('t1', (t) => ({ ...t, name: '둘' }));
    store.updatePreferences((p) => ({ ...p, name: '나' }));
    expect(storage.journalKeys().sort()).toEqual([`${JOURNAL_PREFIX}A:preferences:preferences`, `${JOURNAL_PREFIX}A:trip:t1`]);
    expect((JSON.parse(storage.getItem(`${JOURNAL_PREFIX}A:trip:t1`) ?? '{}') as { value: Trip }).value.name).toBe('둘');
  });

  it('저장에 실패해 되돌린 변경은 기록도 지워요 (다음 실행 때 되살아나지 않아요)', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const { store } = await openTab('A');
    setFaults({ saveFail: true });
    store.updateTrip('t1', (t) => ({ ...t, name: '실패' }));
    await store.flush();
    expect(storage.journalKeys()).toEqual([]);
    expect(store.getTrip('t1')?.name).toBe('처음');
    setFaults(NO_FAULTS);
    const next = await openTab('B');
    expect(next.store.getTrip('t1')?.name).toBe('처음');
  });

  it('앞 쓰기가 끝나고 뒤 쓰기가 남아 있으면 base를 방금 저장된 rev로 바꿔요', async () => {
    await seedTrips(makeTrip({ id: 't1' }));
    const { store, repo } = await openTab('A');
    repo.stepping = true;
    const first = store.updateTrip('t1', (t) => ({ ...t, name: '하나' }));
    store.updateTrip('t1', (t) => ({ ...t, name: '둘' }));
    const entryNow = () => JSON.parse(storage.getItem(`${JOURNAL_PREFIX}A:trip:t1`) ?? '{}') as { base: unknown; value: Trip };
    expect(entryNow().base).toBe(0);
    repo.release();
    await vi.waitFor(() => expect(entryNow().base).toBe(first?.rev));
    expect(entryNow().value.name).toBe('둘');
    repo.release();
    await store.flush();
    expect(storage.journalKeys()).toEqual([]);
  });

  it('기록이 너무 크거나 저장 공간이 차면 남기지 못한 쓰기로 표시해요 (그동안만 닫기 경고)', async () => {
    await seedTrips(makeTrip({ id: 't1' }));
    const { store, repo } = await openTab('A');
    repo.frozen = true;
    store.updateTrip('t1', (t) => ({ ...t, name: '작음' }));
    expect(store.hasUnjournaledWrites()).toBe(false);
    storage.failWrites = true;
    store.updateTrip('t1', (t) => ({ ...t, name: '못 남김' }));
    expect(store.hasUnjournaledWrites()).toBe(true);
    // 더 오래된 모습("작음")이 다음 실행 때 들어가지 않게 예전 기록도 지워요
    expect(storage.journalKeys()).toEqual([]);
  });

  it('기록 하나의 크기 상한을 넘으면 남기지 않아요', () => {
    const journal = new WriteJournal(storage, null, 'A');
    const ok = journal.write({ v: 1, tab: 'A', seq: 1, at: '2026-11-15T00:00:00.000Z', kind: 'trip', id: 'big', op: 'put', value: 'x'.repeat(MAX_ENTRY_CHARS) });
    expect(ok).toBe(false);
    expect(storage.journalKeys()).toEqual([]);
  });

  it('기록 없이 만든 store(단위 테스트·메모리 저장소)는 아무것도 남기지 않아요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    store.putTrip(makeTrip({ id: 'm1' }));
    expect(storage.journalKeys()).toEqual([]);
    expect(store.hasUnjournaledWrites()).toBe(false);
  });
});

describe('다음 실행 때 넣기', () => {
  it('쓰는 중에 닫힌 탭의 변경을 첫 화면 전에 저장소에 넣고 기록을 지워요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: '닫기 직전' }));
    a.store.updatePreferences((p) => ({ ...p, name: '여행자A' }));
    a.store.putTrip(makeTrip({ id: 'fresh', name: '새 여행' }));

    const b = await openTab('B');
    expect(b.store.getTrip('t1')?.name).toBe('닫기 직전');
    expect(b.store.getTrip('fresh')?.name).toBe('새 여행');
    expect(b.store.getState().preferences.name).toBe('여행자A');
    expect((await stored('t1'))?.name).toBe('닫기 직전');
    expect(storage.journalKeys()).toEqual([]);
  });

  it('아직 살아 있는 탭(잠금을 쥔 탭)의 기록은 건드리지 않아요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: 'A가 저장 중' }));
    const liveA: TabLocks = { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) };
    const b = await openTab('B', liveA);
    expect(b.store.getTrip('t1')?.name).toBe('처음');
    expect(storage.journalKeys()).toEqual([`${JOURNAL_PREFIX}A:trip:t1`]);
  });

  it('시작할 때 아직 닫히는 중이던 탭이 닫히면(잠금이 풀리면) 열려 있는 탭이 그 탭의 기록을 바로 넣어요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: 'A가 닫기 직전에 고친 이름' }));
    // A는 아직 잠금을 쥐고 있어요(닫히는 중) → B는 시작할 때 A의 기록을 건너뛰고, A의 잠금이 풀리길 기다려요
    let releaseA: () => void = () => undefined;
    const aClosed = new Promise<void>((resolve) => {
      releaseA = resolve;
    });
    let aAlive = true;
    const locks: TabLocks = {
      hold: () => undefined,
      held: async () => new Set(aAlive ? ['ttotteona:journal-tab:A', 'ttotteona:journal-tab:B'] : ['ttotteona:journal-tab:B']),
      whenReleased: (name) => (name === 'ttotteona:journal-tab:A' ? aClosed : new Promise<void>(() => undefined)),
      exclusive: (_name, task) => task(),
    };
    const b = await openTab('B', locks);
    expect(b.store.getTrip('t1')?.name).toBe('처음');
    expect(storage.journalKeys()).toEqual([`${JOURNAL_PREFIX}A:trip:t1`]);
    // A가 닫혀요 → B가 다음 실행을 기다리지 않고 넣어요
    aAlive = false;
    releaseA();
    await vi.waitFor(() => expect(b.store.getTrip('t1')?.name).toBe('A가 닫기 직전에 고친 이름'));
    await vi.waitFor(() => expect(storage.journalKeys()).toEqual([]));
    expect((await stored('t1'))?.name).toBe('A가 닫기 직전에 고친 이름');
  });

  it('다른 탭이 나중에 저장한 여행을 덮지 않고 항목 단위로 합쳐요 (나중 이름·삭제 표식 유지, 내 메모 추가)', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음', places: [makePlace('p1'), makePlace('p2')] }));
    setFakeNow(new Date('2026-11-10T00:00:00.000Z'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: 'A 이름', notes: [{ date: '2026-11-20', text: 'A 메모', updatedAt: '2026-11-10T00:00:00.000Z' }] }));

    setFakeNow(new Date('2026-11-11T00:00:00.000Z'));
    const c = await openTab('C', { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) });
    c.store.updateTrip('t1', (t) => ({ ...t, name: 'C 이름', places: t.places.filter((p) => p.id !== 'p1') }));
    await c.store.flush();

    setFakeNow(new Date('2026-11-12T00:00:00.000Z'));
    const b = await openTab('B');
    const trip = b.store.getTrip('t1');
    expect(trip?.name).toBe('C 이름');
    expect(trip?.notes.map((n) => n.text)).toEqual(['A 메모']);
    expect(trip?.places.map((p) => p.id)).toEqual(['p2']);
    expect(trip?.deleted?.places.p1?.startsWith('2026-11-11T00:00:00')).toBe(true);
    expect(storage.journalKeys()).toEqual([]);
  });

  it('기록 당시 있던 여행을 다른 탭이 지웠으면 되살리지 않아요', async () => {
    await seedTrips(makeTrip({ id: 't1' }));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: '닫기 직전' }));
    const c = await openTab('C', { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) });
    c.store.removeTrip('t1');
    await c.store.flush();
    const b = await openTab('B');
    expect(b.store.getTrip('t1')).toBeUndefined();
    expect(await stored('t1')).toBeUndefined();
    expect(storage.journalKeys()).toEqual([]);
  });

  it('지우는 중에 닫힌 여행은 지워요. 그 뒤 다른 탭이 고쳤으면 남겨요', async () => {
    await seedTrips(makeTrip({ id: 'gone' }), makeTrip({ id: 'kept' }));
    setFakeNow(new Date('2026-11-10T00:00:00.000Z'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.removeTrip('gone');
    a.store.removeTrip('kept');
    setFakeNow(new Date('2026-11-11T00:00:00.000Z'));
    const c = await openTab('C', { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) });
    c.store.updateTrip('kept', (t) => ({ ...t, name: '나중에 고침' }));
    await c.store.flush();
    const b = await openTab('B');
    expect(b.store.getTrip('gone')).toBeUndefined();
    expect(b.store.getTrip('kept')?.name).toBe('나중에 고침');
  });

  it('설정은 저장소가 더 새로우면 덮지 않아요', async () => {
    setFakeNow(new Date('2026-11-10T00:00:00.000Z'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updatePreferences((p) => ({ ...p, name: 'A' }));
    setFakeNow(new Date('2026-11-11T00:00:00.000Z'));
    const c = await openTab('C', { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) });
    c.store.updatePreferences((p) => ({ ...p, name: 'C' }));
    await c.store.flush();
    const b = await openTab('B');
    expect(b.store.getState().preferences.name).toBe('C');
    expect(storage.journalKeys()).toEqual([]);
  });

  it('사진 메모는 저장소가 기록 당시 모습 그대로일 때만 넣어요 (파일 없는 사진 정보는 만들지 않아요)', async () => {
    const seedRepo = new IdbRepository(dbName);
    await seedRepo.init();
    await seedRepo.putPhoto(makePhoto('ph1', 't1'));
    await seedRepo.putPhoto(makePhoto('ph2', 't1'));
    await seedRepo.putPhoto(makePhoto('ph3', 't1'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updatePhoto('ph1', { note: '닫기 직전 메모' });
    a.store.updatePhoto('ph2', { note: 'A 메모' });
    a.store.updatePhoto('ph3', { note: '지워질 사진' });
    // 그 사이 다른 탭: ph2 메모를 고치고 ph3을 지워요
    await seedRepo.putPhoto({ ...makePhoto('ph2', 't1'), note: '다른 탭 메모' });
    await seedRepo.deletePhoto('ph3');
    const b = await openTab('B');
    const photos = b.store.getState().photos;
    expect(photos.find((p) => p.id === 'ph1')?.note).toBe('닫기 직전 메모');
    expect(photos.find((p) => p.id === 'ph2')?.note).toBe('다른 탭 메모');
    expect(photos.some((p) => p.id === 'ph3')).toBe(false);
    expect(storage.journalKeys()).toEqual([]);
  });

  it('형식이 틀린 기록은 넣지 않고 지워요 (zod 검증)', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    storage.setItem(`${JOURNAL_PREFIX}X:trip:t1`, '{not json');
    storage.setItem(`${JOURNAL_PREFIX}Y:trip:t1`, JSON.stringify({ v: 1, tab: 'Y', seq: 1, at: '2026-11-15T00:00:00.000Z', kind: 'trip', id: 't1', op: 'put', value: { id: 't1', name: '' }, base: 0 }));
    // 키와 내용이 맞지 않는 기록 (다른 여행을 덮으려는 기록)
    storage.setItem(`${JOURNAL_PREFIX}Z:trip:t1`, JSON.stringify({ v: 1, tab: 'Z', seq: 1, at: '2026-11-15T00:00:00.000Z', kind: 'trip', id: 'other', op: 'delete' }));
    const b = await openTab('B');
    expect(b.store.getTrip('t1')?.name).toBe('처음');
    expect(storage.journalKeys()).toEqual([]);
  });

  it('삭제 표식 보관 기간(90일)보다 오래된 기록은 버려요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    setFakeNow(new Date('2026-01-10T00:00:00.000Z'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: '아주 오래전' }));
    setFakeNow(new Date('2026-11-15T00:00:00.000Z'));
    const b = await openTab('B');
    expect(b.store.getTrip('t1')?.name).toBe('처음');
    expect(storage.journalKeys()).toEqual([]);
  });

  it('전체 초기화는 모든 탭의 기록을 지우고, 초기화 전에 남은 기록은 다음 실행 때 버려요', async () => {
    setFakeNow(new Date('2026-11-10T00:00:00.000Z'));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.putTrip(makeTrip({ id: 'fresh' }));
    // 다른 탭이 초기화하기 전에 다시 남은 기록 (예: 초기화 직전에 닫힌 또 다른 탭)
    const orphan = storage.getItem(`${JOURNAL_PREFIX}A:trip:fresh`) ?? '';
    setFakeNow(new Date('2026-11-11T00:00:00.000Z'));
    const c = await openTab('C', { hold: () => undefined, held: async () => new Set(['ttotteona:journal-tab:A']) });
    await c.store.clearAll();
    expect(storage.journalKeys()).toEqual([]);
    expect(storage.getItem(JOURNAL_RESET_KEY)?.startsWith('2026-11-11T00:00:00')).toBe(true);
    storage.setItem(`${JOURNAL_PREFIX}A:trip:fresh`, orphan);
    const b = await openTab('B');
    expect(b.store.getTrip('fresh')).toBeUndefined();
    expect(storage.journalKeys()).toEqual([]);
  });

  it('넣다가 쓰기가 실패하면 기록을 남겨 두고 다음 실행 때 다시 시도해요', async () => {
    await seedTrips(makeTrip({ id: 't1', name: '처음' }));
    const a = await openTab('A');
    a.repo.frozen = true;
    a.store.updateTrip('t1', (t) => ({ ...t, name: '닫기 직전' }));
    setFaults({ saveFail: true });
    const warn = console.warn;
    console.warn = () => undefined;
    try {
      const b = await openTab('B');
      expect(b.store.getTrip('t1')?.name).toBe('처음');
    } finally {
      console.warn = warn;
    }
    expect(storage.journalKeys()).toEqual([`${JOURNAL_PREFIX}A:trip:t1`]);
    setFaults(NO_FAULTS);
    const c = await openTab('C');
    expect(c.store.getTrip('t1')?.name).toBe('닫기 직전');
    expect(storage.journalKeys()).toEqual([]);
  });

  it('메모리 저장소로 바뀌면 넣지도 남기지도 않아요 (기록은 다음에 IndexedDB를 열 때를 위해 그대로)', async () => {
    storage.setItem(`${JOURNAL_PREFIX}A:trip:t1`, JSON.stringify({ v: 1, tab: 'A', seq: 1, at: '2026-11-15T00:00:00.000Z', kind: 'trip', id: 't1', op: 'put', value: makeTrip({ id: 't1' }), base: null }));
    const store = new AppStore(new MemoryRepository(), { journal: new WriteJournal(storage, null, 'B') });
    await store.swapRepository(new MemoryRepository());
    store.putTrip(makeTrip({ id: 'm1' }));
    expect(store.getTrip('t1')).toBeUndefined();
    expect(storage.journalKeys()).toEqual([`${JOURNAL_PREFIX}A:trip:t1`]);
  });
});
