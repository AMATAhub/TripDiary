/**
 * 같이 편집 연결부(collab.ts) 후속 — 실제 저장소 + 가짜 Supabase 클라이언트 (네트워크·실시간 없음).
 *  - 켜면 내 여행의 멤버 수를 서버에서 받아 기기 메타에 기억해요. 멤버 목록을 받을 때마다 고쳐요.
 *  - 닉네임 저장
 *  - id 겹침 풀기(resolveSkippedClash): 내 여행에 멤버가 있으면 옮기지 않아요
 */
import { afterEach, describe, expect, it, vi } from 'vitest';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { leaveTrip, ownSharedKey, refreshMembers, resolveSkippedClash, saveNickname, startCollab } from '@/data/supabase/collab';
import { dismissCollabNotice, getCollab, openCollabTrip, resetCollab, setCollabAccess } from '@/data/supabase/collabState';
import { CloudSync, storeLocalTrips, storeSyncMeta } from '@/data/supabase/sync';
import { makeTrip } from '../helpers/factories';

const ME = '11111111-2222-4333-8444-555555555555';
const FRIEND = 'aaaaaaaa-0000-4000-8000-000000000001';
const OWNER = 'cccccccc-0000-4000-8000-000000000003';

type Row = Record<string, unknown>;

/** leave_trip 요청이 서버에 닿은 순간 할 일 (실시간 신호로 판이 먼저 도는 순서를 흉내 내요) */
let onLeaveRpc: () => void = () => undefined;

/** 여행별 멤버 (나 포함) */
const membersOf: Record<string, string[]> = {};

function fakeClient() {
  const calls: string[] = [];
  const query = (table: string) => {
    const builder: Record<string, unknown> = {};
    let payload: Row | null = null;
    for (const op of ['select', 'eq', 'neq', 'maybeSingle']) builder[op] = () => builder;
    builder.update = (value: Row) => {
      payload = value;
      return builder;
    };
    builder.then = (resolve: (value: unknown) => void) => {
      calls.push(`from:${table}`);
      if (table === 'trip_members') {
        const data = Object.entries(membersOf).flatMap(([tripId, users]) => users.filter((user) => user !== ME).map(() => ({ trip_id: tripId, role: 'editor' })));
        resolve({ data, error: null });
      } else if (table === 'profiles') resolve({ data: payload ? [payload] : { display_name: '' }, error: null });
      else resolve({ data: null, error: null });
    };
    return builder;
  };
  return {
    calls,
    from: query,
    rpc: (fn: string, args: Row) => {
      calls.push(`rpc:${fn}:${String(args?.p_trip_id ?? '')}`);
      if (fn === 'leave_trip') {
        onLeaveRpc();
        return Promise.resolve({ data: true, error: null });
      }
      if (fn === 'list_trip_members') {
        const users = membersOf[String(args.p_trip_id)];
        if (!users) return Promise.resolve({ data: null, error: { code: 'TD002', message: 'no_trip_access' } });
        return Promise.resolve({ data: users.map((user) => ({ user_id: user, display_name: user === ME ? '나' : '친구', role: user === ME ? 'owner' : 'editor', is_me: user === ME })), error: null });
      }
      return Promise.resolve({ data: null, error: null });
    },
  };
}

async function setup() {
  const store = new AppStore(new MemoryRepository());
  await store.init();
  for (const id of ['mine', 'solo']) store.putTrip(makeTrip({ id, name: `여행 ${id}` }));
  await store.flush();
  const meta = storeSyncMeta(store);
  let n = 0;
  const sync = new CloudSync({ local: storeLocalTrips(store), remote: { list: async () => [], push: async () => ({ ok: true, rev: 1 }) }, meta, userId: ME, now: () => new Date('2026-11-30T00:00:00.000Z'), newId: () => `moved_${(n += 1)}` });
  const client = fakeClient();
  resetCollab(ME);
  const stop = startCollab({ store, sync, client, userId: ME });
  return { store, meta, sync, client, stop };
}

let stopCollab: () => void = () => undefined;
afterEach(() => {
  onLeaveRpc = () => undefined;
  for (const notice of getCollab().notices) dismissCollabNotice(notice.id);
  stopCollab();
  resetCollab(null);
  for (const key of Object.keys(membersOf)) delete membersOf[key];
});

describe('collab — 내 여행이 같이 쓰는지 기억', () => {
  it('켜면 서버에서 한 번 받아 상태와 기기 메타에 둬요', async () => {
    membersOf.mine = [ME, FRIEND];
    const { meta, stop } = await setup();
    stopCollab = stop;
    await vi.waitFor(() => expect(getCollab()).toMatchObject({ ownShared: { mine: 2 }, ownSharedStatus: 'ready' }));
    await vi.waitFor(async () => expect(await meta.get(ownSharedKey(ME))).toEqual({ mine: 2 }));
  });

  it('멤버 목록을 받으면 기억을 고쳐요 (모두 나가면 지워요)', async () => {
    membersOf.mine = [ME, FRIEND];
    const { meta, stop } = await setup();
    stopCollab = stop;
    await vi.waitFor(() => expect(getCollab().ownSharedStatus).toBe('ready'));
    membersOf.mine = [ME];
    await refreshMembers('mine');
    expect(getCollab().ownShared).toEqual({});
    expect(await meta.get(ownSharedKey(ME))).toEqual({});
    membersOf.solo = [ME, FRIEND, OWNER];
    await refreshMembers('solo');
    expect(getCollab().ownShared).toEqual({ solo: 3 });
  });

  it('서버에 닿기 전에는 기기에 기억한 값을 먼저 보여 줘요', async () => {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    await store.repository.setMeta(ownSharedKey(ME), { solo: 2, bad: 'x' });
    const sync = new CloudSync({ local: storeLocalTrips(store), remote: { list: async () => [], push: async () => ({ ok: true, rev: 1 }) }, meta: storeSyncMeta(store), userId: ME, now: () => new Date('2026-11-30T00:00:00.000Z') });
    const client = { from: () => ({ select: () => ({ eq: () => ({ neq: () => new Promise(() => undefined) }) }) }), rpc: () => new Promise(() => undefined) };
    resetCollab(ME);
    stopCollab = startCollab({ store, sync, client, userId: ME });
    await vi.waitFor(() => expect(getCollab().ownShared).toEqual({ solo: 2 }));
    expect(getCollab().ownSharedStatus).toBe('loading');
  });
});

describe('collab — 닉네임', () => {
  it('저장하면 상태의 내 닉네임이 바뀌고, 틀린 값은 보내지 않아요', async () => {
    const { client, stop } = await setup();
    stopCollab = stop;
    expect(await saveNickname('  민지 ')).toEqual({ ok: true, data: '민지' });
    expect(getCollab().profile).toEqual({ status: 'ready', nickname: '민지' });
    const before = client.calls.length;
    expect(await saveNickname('')).toMatchObject({ ok: false, reason: 'invalid-nickname' });
    expect(client.calls.length).toBe(before);
  });
});

describe('collab — id 겹침 풀기 (resolveSkippedClash)', () => {
  it('내 여행에 다른 멤버가 있으면 옮기지 않아요', async () => {
    membersOf.mine = [ME, FRIEND];
    const { store, stop } = await setup();
    stopCollab = stop;
    expect(await resolveSkippedClash('mine')).toMatchObject({ ok: false, reason: 'clash-shared' });
    expect(store.getTrip('mine')).toBeDefined();
  });

  it('같이 쓰는 남의 여행·기기에 없는 여행은 옮기지 않아요', async () => {
    const { stop } = await setup();
    stopCollab = stop;
    setCollabAccess({ solo: { ownerId: OWNER, role: 'editor' } });
    expect(await resolveSkippedClash('solo')).toMatchObject({ ok: false, reason: 'clash-shared' });
    expect(await resolveSkippedClash('nope')).toMatchObject({ ok: false, reason: 'clash-missing' });
  });

  it('서버에 없거나 멤버가 없는 내 여행은 새 id로 옮겨요 (내용·이름 그대로)', async () => {
    const { store, stop } = await setup();
    stopCollab = stop;
    const before = store.getTrip('solo')!;
    const result = await resolveSkippedClash('solo');
    expect(result).toEqual({ ok: true, data: { movedTo: 'moved_1', localId: null } }); // 동기화가 꺼져 있어 아직 받지 못했어요
    expect(store.getTrip('solo')).toBeUndefined();
    expect(store.getTrip('moved_1')).toMatchObject({ name: before.name, places: before.places });
  });
});

describe('collab — 같이 쓰지 않는 내 여행은 멤버를 묻지 않아요 (코드리뷰 #10)', () => {
  it('내 여행 목록을 받은 뒤 같이 쓰지 않는 여행을 열어도 list_trip_members를 부르지 않아요', async () => {
    membersOf.mine = [ME, FRIEND];
    const { client, stop } = await setup();
    stopCollab = stop;
    const closeSolo = openCollabTrip('solo');
    const closeMine = openCollabTrip('mine');
    await vi.waitFor(() => expect(getCollab().ownSharedStatus).toBe('ready'));
    await vi.waitFor(() => expect(getCollab().members.mine?.status).toBe('ready'));
    expect(getCollab().members.solo).toEqual({ status: 'ready', list: [] });
    expect(client.calls.filter((call) => call.startsWith('rpc:list_trip_members'))).toEqual(['rpc:list_trip_members:mine']);
    closeSolo();
    closeMine();
  });
});

describe('collab — 나가기 (E2E 결함 2, 코드리뷰 #11)', () => {
  it('나가는 중에 판이 먼저 돌아도 사본은 하나고 안내도 "나왔어요" 하나예요', async () => {
    const { store, sync, meta, stop } = await setup();
    stopCollab = stop;
    await meta.set(`cloud:access:${ME}`, { solo: { ownerId: OWNER, role: 'editor' } });
    setCollabAccess({ solo: { ownerId: OWNER, role: 'editor' } });
    // 서버에서 나가는 순간 실시간 신호가 와서 전체 판이 먼저 돌아요 (서버 목록에는 이미 없어요)
    let racing: Promise<unknown> = Promise.resolve();
    onLeaveRpc = () => {
      racing = sync.sync();
    };
    const result = await leaveTrip('solo');
    await racing;
    expect(result).toMatchObject({ ok: true });
    const copies = store.getState().trips.filter((trip) => trip.name.endsWith('(내 사본)'));
    expect(copies).toHaveLength(1);
    expect(store.getTrip('solo')).toBeUndefined();
    const notices = getCollab().notices.filter((notice) => notice.kind === 'detached');
    expect(notices.map((notice) => [notice.fromId, notice.reason])).toEqual([['solo', 'left']]);
  });
});
