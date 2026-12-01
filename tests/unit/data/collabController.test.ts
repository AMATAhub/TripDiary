/**
 * 같이 편집 — 로그인·로그아웃 흐름(sync.ts 컨트롤러)에서 지켜야 할 것 (가짜 인증·가짜 서버, 네트워크 없음).
 *  - 내 id(me)는 같이 편집 세션이 만들어진 뒤에 알려요 (me를 보고 도는 화면 effect가 세션을 바로 써요)
 *  - 로그아웃 상태에서도 이 기기 주인의 같이 쓰는 여행을 알아봐요 (편집자 여행이 owner로 보이지 않게)
 *  - 로그아웃·계정 전환 때 편집 링크 토큰을 기기에서 지워요
 *  - 사본 안내는 확인을 누를 때까지 기기에 남아서 새로고침해도 다시 나와요
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthState } from '@/data/supabase/auth';
import type { PushInput, PushResult, RemoteTripRecord } from '@/data/supabase/remoteTrips';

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
const fake = vi.hoisted(() => ({
  rpc: (async () => ({ data: null, error: null })) as (fn: string, args: unknown) => Promise<{ data: unknown; error: unknown }>,
  list: (): Promise<unknown[]> => Promise.resolve([]),
  get: (async () => undefined) as (owner: string, id: string) => Promise<unknown>,
}));
vi.mock('@/data/supabase/client', () => ({ getSupabase: () => Promise.resolve({ rpc: (fn: string, args: unknown) => fake.rpc(fn, args), from: () => ({}) }) }));
vi.mock('@/data/supabase/remoteTrips', () => ({
  SupabaseRemoteTrips: class {
    list(): Promise<RemoteTripRecord[]> {
      return fake.list() as Promise<RemoteTripRecord[]>;
    }
    get(owner: string, id: string): Promise<RemoteTripRecord | undefined> {
      return fake.get(owner, id) as Promise<RemoteTripRecord | undefined>;
    }
    push(input: PushInput): Promise<PushResult> {
      void input;
      return Promise.resolve({ ok: true, rev: 1 });
    }
  },
}));

const { AppStore } = await import('@/data/store');
const { MemoryRepository } = await import('@/data/memoryRepository');
const { DEVICE_OWNER_KEY, NOTICES_KEY, noticeDetached, startCloudSync } = await import('@/data/supabase/sync');
const { dismissCollabNotice, getCollab, linksKey, resetCollab, subscribeCollab } = await import('@/data/supabase/collabState');
const { acceptEmailInvite, previewInvite } = await import('@/data/supabase/collab');
const { syncNow } = await import('@/data/supabase/sync');
const { makeTrip } = await import('../helpers/factories');

const USER = 'user-1';
const OWNER = 'cccccccc-0000-4000-8000-000000000003';
const signedIn: AuthState = { status: 'signed-in', user: { id: USER, email: 'a@example.com' }, recovery: false, linkError: null };

async function newStore(repo = new MemoryRepository()) {
  const store = new AppStore(repo);
  await store.init();
  return store;
}

describe('sync 컨트롤러 — 같이 편집', () => {
  let stop: () => void = () => undefined;
  beforeEach(() => {
    auth = signedOut;
    authListeners.clear();
    fake.rpc = () => Promise.resolve({ data: null, error: null });
    fake.list = () => Promise.resolve([]);
    fake.get = () => Promise.resolve(undefined);
    resetCollab(null);
    for (const notice of getCollab().notices) dismissCollabNotice(notice.id);
  });
  afterEach(() => stop());

  it('내 id는 같이 편집 세션이 만들어진 뒤에 알려요 — 알린 순간 바로 초대 미리보기를 불러도 로그인 오류가 아니에요', async () => {
    const store = await newStore();
    stop = startCloudSync(store);
    const seen: Promise<{ ok: boolean; reason?: string }>[] = [];
    const unsubscribe = subscribeCollab(() => {
      if (getCollab().me && seen.length === 0) seen.push(previewInvite('x') as Promise<{ ok: boolean; reason?: string }>);
    });
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCollab().me).toBe(USER));
    unsubscribe();
    expect(seen).toHaveLength(1);
    expect(await seen[0]).not.toMatchObject({ reason: 'auth' });
  });

  it('로그아웃 상태로 열어도 이 기기 주인의 같이 쓰는 여행(편집자)을 메타에서 알려요', async () => {
    const repo = new MemoryRepository();
    await repo.setMeta(DEVICE_OWNER_KEY, USER);
    await repo.setMeta(`cloud:access:${USER}`, { t: { ownerId: OWNER, role: 'editor' } });
    const store = await newStore(repo);
    stop = startCloudSync(store);
    await vi.waitFor(() => expect(getCollab().access).toEqual({ t: { ownerId: OWNER, role: 'editor' } }));
    expect(getCollab().me).toBeNull();
  });

  it('로그인했다가 로그아웃해도 편집자 여행은 editor로 남아요', async () => {
    const repo = new MemoryRepository();
    await repo.setMeta(DEVICE_OWNER_KEY, USER);
    await repo.setMeta(`cloud:access:${USER}`, { t: { ownerId: OWNER, role: 'editor' } });
    const store = await newStore(repo);
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCollab().me).toBe(USER));
    setAuth(signedOut);
    await vi.waitFor(() => expect(getCollab().me).toBeNull());
    await vi.waitFor(() => expect(getCollab().access).toEqual({ t: { ownerId: OWNER, role: 'editor' } }));
  });

  it('로그아웃하면 이 기기에 둔 편집 링크 토큰을 지워요 (다른 계정의 것은 그대로)', async () => {
    const repo = new MemoryRepository();
    await repo.setMeta(linksKey(USER), { t: { inviteId: 'i', token: 'secret' } });
    await repo.setMeta(linksKey('other'), { x: { inviteId: 'j', token: 'keep' } });
    const store = await newStore(repo);
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCollab().me).toBe(USER));
    expect(await repo.getMeta(linksKey(USER))).toEqual({ t: { inviteId: 'i', token: 'secret' } });
    setAuth(signedOut);
    await vi.waitFor(async () => expect(await repo.getMeta(linksKey(USER))).toEqual({}));
    expect(await repo.getMeta(linksKey('other'))).toEqual({ x: { inviteId: 'j', token: 'keep' } });
  });

  it('사본 안내는 확인을 누를 때까지 기기에 남아서, 새로고침(다시 시작)해도 다시 나와요', async () => {
    const repo = new MemoryRepository();
    const store = await newStore(repo);
    store.putTrip(makeTrip({ id: 'copy_1', name: '여행 (내 사본)' }));
    await store.flush();
    stop = startCloudSync(store);
    noticeDetached([{ fromId: 't', toId: 'copy_1', name: '여행', copyName: '여행 (내 사본)', ownerId: OWNER, reason: 'left' }]);
    await vi.waitFor(async () => expect(await repo.getMeta<unknown[]>(NOTICES_KEY)).toHaveLength(1));

    // 새로고침: 화면 메모리는 사라지고 기기 저장소는 남아요
    stop();
    resetCollab(null);
    for (const notice of getCollab().notices) dismissCollabNotice(notice.id);
    expect(getCollab().notices).toEqual([]);
    const reopened = await newStore(repo);
    stop = startCloudSync(reopened);
    await vi.waitFor(() => expect(getCollab().notices.map((notice) => notice.id)).toEqual(['detached:copy_1']));
    expect(getCollab().notices[0]).toMatchObject({ kind: 'detached', reason: 'left', copyName: '여행 (내 사본)' });

    // 확인을 누르면 지워져요
    dismissCollabNotice('detached:copy_1');
    await vi.waitFor(async () => expect(await repo.getMeta<unknown[]>(NOTICES_KEY)).toEqual([]));
  });

  it('저장된 안내가 이상하거나 사본이 이미 없으면 버려요', async () => {
    const repo = new MemoryRepository();
    await repo.setMeta(NOTICES_KEY, [{ id: 'x' }, 'bad', { id: 'detached:gone', kind: 'detached', tripId: 'gone', fromId: 'a', name: 'n', copyName: 'c', reason: 'left', title: 't', message: 'm' }]);
    const store = await newStore(repo);
    stop = startCloudSync(store);
    await vi.waitFor(async () => expect(await repo.getMeta<unknown[]>(NOTICES_KEY)).toEqual([]));
    expect(getCollab().notices).toEqual([]);
  });

  it('초대를 받으면 돌고 있던 판(수락 전 목록)을 쓰지 않고 그 여행을 새로 받아서 localId를 돌려줘요 (코드리뷰 #5)', async () => {
    const store = await newStore();
    const record = { id: 't', ownerId: OWNER, role: 'editor', rev: 1, updatedAt: '2026-11-02T00:00:00.000Z', deleted: false, trip: makeTrip({ id: 't', name: '같이 가는 여행' }) };
    let accepted = false;
    let listed: () => void = () => undefined;
    const listedPromise = new Promise<void>((resolve) => {
      listed = resolve;
    });
    let release: () => void = () => undefined;
    const gate = new Promise<void>((resolve) => {
      release = resolve;
    });
    let lists = 0;
    fake.list = async () => {
      lists += 1;
      if (lists < 2) return []; // 전체 판이 수락 전에 목록을 받았어요
      return accepted ? [record] : [];
    };
    fake.get = async () => (accepted ? record : undefined);
    fake.rpc = async (fn) => (fn === 'accept_email_invite' ? { data: { ok: true, owner_id: OWNER, trip_id: 't', role: 'editor', already_member: false }, error: null } : { data: null, error: null });
    stop = startCloudSync(store);
    setAuth(signedIn);
    await vi.waitFor(() => expect(getCollab().me).toBe(USER));
    await vi.waitFor(() => expect(lists).toBeGreaterThan(0)); // 로그인 직후의 첫 판이 끝나요
    await vi.waitFor(() => expect(getCollab().ownSharedStatus).not.toBe('idle'));
    // 두 번째 전체 판: 목록을 받은 채 끝나지 않아요
    fake.list = async () => {
      listed();
      await gate;
      return [];
    };
    const running = syncNow();
    await listedPromise;
    accepted = true;
    const joined = acceptEmailInvite('11111111-2222-4333-8444-555555555555');
    release();
    await running;
    expect(await joined).toMatchObject({ ok: true, data: { tripId: 't', localId: 't' } });
    expect(store.getTrip('t')?.name).toBe('같이 가는 여행');
    expect(getCollab().access.t).toEqual({ ownerId: OWNER, role: 'editor' });
  });
});
