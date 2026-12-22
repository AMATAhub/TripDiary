/**
 * 로그인하면 버튼을 누르지 않아도 동기화해요 (가짜 인증·가짜 서버).
 *  - 로그인 순간 서버의 여행을 기기로 받아요
 *  - 로그인한 동안 기기에서 고친 여행은 저절로 올려요
 *  - 이 기기에서 직접 끈 경우에는 아무것도 주고받지 않아요
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Trip, tripSchema } from '@/domain/types';
import type { AuthState } from '@/data/supabase/auth';
import type { PushInput, PushResult, RemoteTripRecord } from '@/data/supabase/remoteTrips';

const T0 = '2026-11-01T00:00:00.000Z';
function makeTrip(id: string, name: string): Trip {
  return tripSchema.parse({
    id,
    name,
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    startDate: '2026-12-01',
    endDate: '2026-12-03',
    timezone: 'Asia/Tokyo',
    places: [],
    schedule: [],
    visits: [],
    notes: [],
    rev: 1,
    createdAt: T0,
    updatedAt: T0,
  });
}

// ── 가짜 인증 ──
const signedOut: AuthState = { status: 'signed-out', user: null, recovery: false, linkError: null };
let auth: AuthState = signedOut;
const authListeners = new Set<() => void>();
function setAuth(next: AuthState) {
  auth = next;
  authListeners.forEach((listener) => listener());
}
vi.mock('@/data/supabase/auth', () => ({
  getAuthState: () => auth,
  initAuth: () => Promise.resolve(),
  subscribeAuth: (listener: () => void) => {
    authListeners.add(listener);
    return () => authListeners.delete(listener);
  },
}));
vi.mock('@/data/supabase/config', () => ({ isCloudConfigured: () => true }));
vi.mock('@/data/supabase/client', () => ({ getSupabase: () => Promise.resolve({}) }));

// ── 가짜 서버 ──
const server = new Map<string, RemoteTripRecord>();
const calls = { list: 0, push: [] as PushInput[] };
vi.mock('@/data/supabase/remoteTrips', () => ({
  SupabaseRemoteTrips: class {
    list(): Promise<RemoteTripRecord[]> {
      calls.list += 1;
      return Promise.resolve([...server.values()]);
    }
    push(input: PushInput): Promise<PushResult> {
      calls.push.push(input);
      const current = server.get(input.id);
      if ((current?.rev ?? null) !== input.expectedRev) return Promise.resolve({ ok: false, current: current ?? null });
      const rev = (current?.rev ?? 0) + 1;
      server.set(input.id, { id: input.id, rev, updatedAt: input.updatedAt, deleted: input.trip === null, trip: input.trip });
      return Promise.resolve({ ok: true, rev });
    }
  },
}));

const { AppStore } = await import('@/data/store');
const { MemoryRepository } = await import('@/data/memoryRepository');
const { getCloudStatus, startCloudSync } = await import('@/data/supabase/sync');

const signedIn: AuthState = { status: 'signed-in', user: { id: 'user-1', email: 'a@example.com' }, recovery: false, linkError: null };
const realTrips = (store: InstanceType<typeof AppStore>) => store.getState().trips.filter((trip) => !trip.isSample);

describe('로그인하면 저절로 동기화', () => {
  let stop: () => void = () => undefined;

  beforeEach(() => {
    auth = signedOut;
    authListeners.clear();
    server.clear();
    calls.list = 0;
    calls.push = [];
  });
  afterEach(() => stop());

  it('로그인하는 순간 서버의 여행을 기기로 받아요 (버튼 없이)', async () => {
    const fromCloud = makeTrip('cloud-1', '다른 기기에서 만든 여행');
    server.set('cloud-1', { id: 'cloud-1', rev: 1, updatedAt: T0, deleted: false, trip: fromCloud });
    const store = new AppStore(new MemoryRepository());
    await store.init();
    stop = startCloudSync(store);

    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(calls.list).toBe(0); // 로그인 전에는 서버를 부르지 않아요

    setAuth(signedIn);
    await vi.waitFor(() => expect(realTrips(store).map((trip) => trip.name)).toContain('다른 기기에서 만든 여행'));
  });

  it('로그인한 동안 기기에서 만든 여행은 저절로 올려요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(calls.list).toBeGreaterThan(0));

    await store.importTrips([makeTrip('local-1', '이 기기에서 만든 여행')], []);
    await vi.waitFor(() => expect(server.get('local-1')?.trip?.name).toBe('이 기기에서 만든 여행'), { timeout: 5_000 });
  });

  it('인터넷 없이 연 동안(kept)에는 서버를 부르지 않고 "연결되면 올려요"로 보이고, 표를 받으면 그동안 만든 것을 올려요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    stop = startCloudSync(store);
    setAuth({ ...signedIn, kept: true });
    await store.importTrips([makeTrip('local-1', '오프라인에서 만든 여행')], []);
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls.list).toBe(0);
    expect(getCloudStatus()).toMatchObject({ enabled: true, state: 'offline' });

    setAuth({ ...signedIn, kept: false });
    await vi.waitFor(() => expect(server.get('local-1')?.trip?.name).toBe('오프라인에서 만든 여행'), { timeout: 5_000 });
    expect(calls.push).toHaveLength(1);
  });

  it('기다리던 로그인을 서버가 거절하면 동기화 상태도 꺼져요. 서버는 부르지 않아요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    stop = startCloudSync(store);
    setAuth({ ...signedIn, kept: true });
    setAuth(signedOut);
    expect(getCloudStatus()).toMatchObject({ enabled: false, state: 'idle' });
    expect(calls.list).toBe(0);
  });

  it('이 기기에서 동기화를 끈 경우에는 로그인해도 주고받지 않아요', async () => {
    server.set('cloud-1', { id: 'cloud-1', rev: 1, updatedAt: T0, deleted: false, trip: makeTrip('cloud-1', '클라우드 여행') });
    const store = new AppStore(new MemoryRepository());
    await store.init();
    store.updatePreferences((prefs) => ({ ...prefs, cloudSyncOff: true }));
    stop = startCloudSync(store);
    setAuth(signedIn);

    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(calls.list).toBe(0);
    expect(realTrips(store).map((trip) => trip.id)).not.toContain('cloud-1');
  });
});
