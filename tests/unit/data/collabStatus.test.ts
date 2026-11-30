/**
 * 같이 편집 후속 — 동기화 상태(CloudStatus)에 실리는 값 (가짜 인증·가짜 서버, 같이 편집 연결부는 끔).
 *  - id가 겹쳐 받지 못한 같이 쓰는 여행(clashes)
 *  - 계정 전환 "합치기": 이전 계정이 멤버로 참여한 여행 수(heldBack)와, 그 여행을 새 계정에 올리지 않기
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { type Trip, tripSchema } from '@/domain/types';
import type { AuthState } from '@/data/supabase/auth';
import type { PushInput, PushResult, RemoteTripRecord } from '@/data/supabase/remoteTrips';

const T0 = '2026-11-01T00:00:00.000Z';
const ME = 'user-1';
const FRIEND = 'aaaaaaaa-0000-4000-8000-000000000001';

function makeTrip(id: string, name: string): Trip {
  return tripSchema.parse({ id, name, destinations: [{ city: '교토', country: '일본', countryCode: '392' }], startDate: '2026-12-01', endDate: '2026-12-03', timezone: 'Asia/Tokyo', rev: 1, createdAt: T0, updatedAt: T0 });
}

let auth: AuthState = { status: 'signed-out', user: null, recovery: false, linkError: null };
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
vi.mock('@/data/supabase/collab', () => ({ startCollab: () => () => undefined }));

/** 주인별 서버 (키: 주인/id) */
const rows = new Map<string, RemoteTripRecord>();
const pushes: PushInput[] = [];
vi.mock('@/data/supabase/remoteTrips', () => ({
  SupabaseRemoteTrips: class {
    constructor(
      _client: unknown,
      private userId: string,
    ) {}
    list(): Promise<RemoteTripRecord[]> {
      return Promise.resolve([...rows.values()].filter((row) => (row.ownerId ?? this.userId) === this.userId || row.role).map((row) => structuredClone(row)));
    }
    push(input: PushInput): Promise<PushResult> {
      pushes.push(structuredClone(input));
      const ownerId = input.ownerId ?? this.userId;
      const key = `${ownerId}/${input.id}`;
      const current = rows.get(key);
      if ((current?.rev ?? null) !== input.expectedRev) return Promise.resolve({ ok: false, current: current ?? null });
      const rev = (current?.rev ?? 0) + 1;
      rows.set(key, { id: input.id, ownerId, role: current?.role, rev, updatedAt: input.updatedAt, deleted: input.trip === null, trip: input.trip });
      return Promise.resolve({ ok: true, rev });
    }
  },
}));

const { AppStore } = await import('@/data/store');
const { MemoryRepository } = await import('@/data/memoryRepository');
const { DEVICE_OWNER_KEY, getCloudStatus, resolveAccountSwitch, startCloudSync } = await import('@/data/supabase/sync');

const signedIn: AuthState = { status: 'signed-in', user: { id: ME, email: 'a@example.com' }, recovery: false, linkError: null };

describe('동기화 상태 — 같이 편집 후속', () => {
  let stop: () => void = () => undefined;

  beforeEach(() => {
    auth = { status: 'signed-out', user: null, recovery: false, linkError: null };
    authListeners.clear();
    rows.clear();
    pushes.length = 0;
  });
  afterEach(() => stop());

  it('id가 겹쳐 받지 못한 같이 쓰는 여행을 상태(clashes)에 실어요', async () => {
    rows.set(`${FRIEND}/same`, { id: 'same', ownerId: FRIEND, role: 'editor', rev: 1, updatedAt: T0, deleted: false, trip: makeTrip('same', '친구 여행') });
    const store = new AppStore(new MemoryRepository());
    await store.init();
    await store.importTrips([makeTrip('same', '내 여행')], []);
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCloudStatus().clashes).toEqual([{ kind: 'shared', ownerId: FRIEND, tripId: 'same', name: '친구 여행', localName: '내 여행', resolvable: true }]));
    expect(store.getTrip('same')?.name).toBe('내 여행');
  });

  it('계정 전환: 이전 계정이 참여한 여행 수를 먼저 알려 주고, 합치기는 내 여행만 올려요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    await store.importTrips([makeTrip('joined', '친구가 만든 여행'), makeTrip('mine', '이전 계정의 내 여행')], []);
    await store.repository.setMeta(DEVICE_OWNER_KEY, 'user-old');
    await store.repository.setMeta('cloud:access:user-old', { joined: { ownerId: FRIEND, role: 'editor' }, notHere: { ownerId: FRIEND, role: 'editor' } });
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCloudStatus()).toMatchObject({ issue: 'account-switch', heldBack: 1 }));
    expect(pushes).toEqual([]);

    expect(await resolveAccountSwitch('merge')).toEqual({ heldBack: 1 });
    await vi.waitFor(() => expect(rows.get(`${ME}/mine`)?.trip?.name).toBe('이전 계정의 내 여행'));
    expect(pushes.map((push) => push.id)).toEqual(['mine']);
    expect(rows.has(`${ME}/joined`)).toBe(false);
    expect(store.getTrip('joined')?.name).toBe('친구가 만든 여행'); // 기기에는 그대로
    expect(getCloudStatus()).toMatchObject({ issue: null, heldBack: 1, pending: 0 });
    expect(await store.repository.getMeta('cloud:held:user-1')).toEqual(['joined']);
  });

  it('계정 전환 상태가 아니면 아무것도 하지 않고 null이에요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCloudStatus().enabled).toBe(true));
    expect(await resolveAccountSwitch('merge')).toBeNull();
  });
});
