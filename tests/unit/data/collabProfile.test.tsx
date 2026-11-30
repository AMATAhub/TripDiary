/**
 * 같이 편집 후속 — 닉네임(profiles.display_name), 내 여행의 "같이 쓰는지" 기억, 탈퇴 경고 숫자.
 * (네트워크 없음 — 가짜 쿼리 빌더가 부른 테이블·조건을 기록해요)
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { act, renderHook } from '@testing-library/react';
import type { ReactNode } from 'react';
import { afterEach, describe, expect, it } from 'vitest';
import { StoreProvider, useSharedTripCounts, useSharedTripIds, useTripAccess } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { getCollab, isSharedTrip, resetCollab, setCollabAccess, setOwnShared, setOwnSharedCount, setProfile, setTripMembers } from '@/data/supabase/collabState';
import { COLLAB_MESSAGES, MembersApi } from '@/data/supabase/membersApi';
import type { SyncMeta } from '@/data/supabase/sync';
import { presenceColor } from '@/domain/collab';
import { makeTrip } from '../helpers/factories';

const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';

type Reply = { data?: unknown; error?: { code: string; message: string } | null } | 'throw';

/** from(table).select/update/eq/neq/maybeSingle 체인을 기록하는 가짜 */
class FakeQueryClient {
  log: { table: string; ops: [string, ...unknown[]][] }[] = [];
  replies = new Map<string, Reply>();
  reply(table: string, value: Reply) {
    this.replies.set(table, value);
    return this;
  }
  from(table: string) {
    const entry = { table, ops: [] as [string, ...unknown[]][] };
    this.log.push(entry);
    const reply = this.replies.get(table) ?? { data: null };
    const builder: Record<string, unknown> = {};
    for (const op of ['select', 'update', 'eq', 'neq', 'maybeSingle']) {
      builder[op] = (...args: unknown[]) => {
        entry.ops.push([op, ...args]);
        return builder;
      };
    }
    builder.then = (resolve: (value: unknown) => void, reject: (error: unknown) => void) =>
      reply === 'throw' ? reject(new Error('offline')) : resolve({ data: reply.data ?? null, error: reply.error ?? null });
    return builder;
  }
  rpc() {
    return Promise.resolve({ data: null, error: null });
  }
}

class Meta implements SyncMeta {
  data = new Map<string, unknown>();
  async get<T>(key: string) {
    return structuredClone(this.data.get(key)) as T | undefined;
  }
  async set(key: string, value: unknown) {
    this.data.set(key, structuredClone(value));
  }
}

function api(client: FakeQueryClient) {
  return new MembersApi({ client: client as unknown as SupabaseClient, meta: new Meta(), userId: ME, now: () => new Date('2026-11-30T00:00:00.000Z') });
}

afterEach(() => resetCollab(null));

describe('MembersApi — 내 닉네임', () => {
  it('내 프로필 줄의 display_name만 읽어요. 비어 있으면 빈 글자', async () => {
    const client = new FakeQueryClient().reply('profiles', { data: { display_name: '  민지 ' } });
    expect(await api(client).getMyNickname()).toEqual({ ok: true, data: '민지' });
    expect(client.log).toEqual([{ table: 'profiles', ops: [['select', 'display_name'], ['eq', 'id', ME], ['maybeSingle']] }]);
    const empty = new FakeQueryClient().reply('profiles', { data: null });
    expect(await api(empty).getMyNickname()).toEqual({ ok: true, data: '' });
  });

  it('저장은 앞뒤 공백을 빼고 내 줄만 고쳐요', async () => {
    const client = new FakeQueryClient().reply('profiles', { data: [{ display_name: '민지' }] });
    expect(await api(client).setMyNickname('  민지  ')).toEqual({ ok: true, data: '민지' });
    expect(client.log[0]?.ops).toEqual([['update', { display_name: '민지' }], ['eq', 'id', ME], ['select', 'display_name']]);
  });

  it('비었거나 20자를 넘으면 서버에 보내지 않고 해요체 문장으로 알려요', async () => {
    const client = new FakeQueryClient();
    for (const value of ['', '   ', '가'.repeat(21)]) {
      expect(await api(client).setMyNickname(value)).toEqual({ ok: false, reason: 'invalid-nickname', error: COLLAB_MESSAGES['invalid-nickname'] });
    }
    expect(client.log).toEqual([]);
    expect(COLLAB_MESSAGES['invalid-nickname']).toBe('닉네임은 1~20자로 적어 주세요.');
  });

  it('고친 줄이 없으면 auth, 서버 검사(23514)는 invalid-nickname, 예외는 network', async () => {
    expect(await api(new FakeQueryClient().reply('profiles', { data: [] })).setMyNickname('민지')).toMatchObject({ reason: 'auth' });
    expect(await api(new FakeQueryClient().reply('profiles', { error: { code: '23514', message: 'check' } })).setMyNickname('민지')).toMatchObject({ reason: 'invalid-nickname' });
    expect(await api(new FakeQueryClient().reply('profiles', 'throw')).getMyNickname()).toMatchObject({ reason: 'network' });
  });
});

describe('MembersApi — 내 여행의 멤버 수 (listOwnedShared)', () => {
  it('내가 주인인 trip_members 줄을 여행별로 세요 (소유자 1명을 더해요)', async () => {
    const client = new FakeQueryClient().reply('trip_members', { data: [{ trip_id: 'a', role: 'editor' }, { trip_id: 'a', role: 'editor' }, { trip_id: 'b', role: 'viewer' }, { trip_id: 42 }, null] });
    expect(await api(client).listOwnedShared()).toEqual({ ok: true, data: { a: 3, b: 2 } });
    expect(client.log[0]?.ops).toEqual([['select', 'trip_id, role'], ['eq', 'owner_id', ME], ['neq', 'role', 'owner']]);
  });

  it('오류는 던지지 않고 이유로 돌려줘요', async () => {
    expect(await api(new FakeQueryClient().reply('trip_members', 'throw')).listOwnedShared()).toMatchObject({ ok: false, reason: 'network' });
  });
});

describe('collabState — 같이 쓰는지 기억·닉네임', () => {
  const member = (userId: string, nickname: string, isMe: boolean) => ({ userId, nickname, role: isMe ? ('owner' as const) : ('editor' as const), isMe, color: presenceColor(userId) });

  it('멤버 목록을 아직 받지 않았으면 기기에 기억한 수로, 받았으면 받은 목록으로 판단해요', () => {
    resetCollab(ME);
    expect(isSharedTrip(getCollab(), 'mine')).toBe(false);
    expect(setOwnSharedCount('mine', 3)).toBe(true);
    expect(setOwnSharedCount('mine', 3)).toBe(false); // 같으면 바꾸지 않아요
    expect(isSharedTrip(getCollab(), 'mine')).toBe(true);
    setTripMembers('mine', { status: 'loading', list: [] });
    expect(isSharedTrip(getCollab(), 'mine')).toBe(true);
    setTripMembers('mine', { status: 'ready', list: [member(ME, '나', true)] });
    expect(isSharedTrip(getCollab(), 'mine')).toBe(false); // 멤버가 모두 나갔어요
    setOwnSharedCount('mine', 1);
    expect(getCollab().ownShared).toEqual({});
  });

  it('닉네임을 바꾸면 받아 둔 멤버 목록의 내 줄도 바뀌어요 (빈 닉네임은 멤버)', () => {
    resetCollab(ME);
    setTripMembers('t', { status: 'ready', list: [member(OWNER, '주인', false), member(ME, '멤버', true)] });
    setProfile({ status: 'ready', nickname: '민지' });
    expect(getCollab().members.t?.list.map((item) => item.nickname)).toEqual(['주인', '민지']);
    setProfile({ status: 'ready', nickname: '' });
    expect(getCollab().members.t?.list.map((item) => item.nickname)).toEqual(['주인', '멤버']);
  });

  it('로그아웃(resetCollab)하면 계정에 묶인 기억을 비워요', () => {
    resetCollab(ME);
    setOwnShared({ mine: 2 }, 'ready');
    setProfile({ status: 'ready', nickname: '민지' });
    resetCollab(null);
    expect(getCollab()).toMatchObject({ ownShared: {}, ownSharedStatus: 'idle', profile: { status: 'idle', nickname: null } });
  });
});

describe('훅 — 목록 칩과 탈퇴 경고 숫자', () => {
  async function storeWith(ids: string[]) {
    const store = new AppStore(new MemoryRepository());
    await store.init();
    for (const id of ids) store.putTrip(makeTrip({ id, name: `여행 ${id}` }));
    const wrapper = ({ children }: { children: ReactNode }) => <StoreProvider store={store}>{children}</StoreProvider>;
    return { store, wrapper };
  }

  it('useSharedTripIds: 기억한 내 여행 + 참여한 여행 (네트워크 없이)', async () => {
    const { wrapper } = await storeWith(['mine', 'solo', 'joined']);
    act(() => resetCollab(ME));
    const hook = renderHook(() => useSharedTripIds(), { wrapper });
    expect([...hook.result.current]).toEqual([]);
    act(() => {
      setOwnShared({ mine: 2, gone: 4 });
      setCollabAccess({ joined: { ownerId: OWNER, role: 'editor' } });
    });
    expect([...hook.result.current].sort()).toEqual(['joined', 'mine']); // 기기에 없는 'gone'은 빠져요
    const access = renderHook(() => useTripAccess('mine'), { wrapper });
    expect(access.result.current.shared).toBe(true);
  });

  it('useSharedTripCounts: 내가 만든 같이 쓰는 여행·참여한 여행 수 (이 기기에 있는 것만)', async () => {
    const { wrapper } = await storeWith(['mine', 'mine2', 'solo', 'joined']);
    act(() => {
      resetCollab(null); // 로그아웃 상태라 서버에 묻지 않아요
      setOwnShared({ mine: 2, mine2: 5, gone: 3 }, 'ready');
      setCollabAccess({ joined: { ownerId: OWNER, role: 'editor' }, other: { ownerId: OTHER, role: 'editor' } });
    });
    const hook = renderHook(() => useSharedTripCounts(), { wrapper });
    expect(hook.result.current).toMatchObject({ owned: 2, joined: 1, status: 'ready' });
  });
});
