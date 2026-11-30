/**
 * 같이 편집 멤버·초대 API: RPC 이름·인자 모양, 서버 값 검사, 오류 → 해요체 문장, 편집 링크 토큰 기억.
 * (네트워크 없음 — 가짜 클라이언트가 부른 RPC를 기록해요)
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { describe, expect, it } from 'vitest';
import { COLLAB_MESSAGES, MembersApi } from '@/data/supabase/membersApi';
import type { SyncMeta } from '@/data/supabase/sync';
import { presenceColor } from '@/domain/collab';

const ME = '11111111-2222-4333-8444-555555555555';
const OWNER = 'aaaaaaaa-0000-4000-8000-000000000001';
const OTHER = 'bbbbbbbb-0000-4000-8000-000000000002';
const INVITE = 'cccccccc-0000-4000-8000-000000000003';
const TOKEN = 'a'.repeat(64);
const NOW = new Date('2026-11-30T00:00:00.000Z');

type Reply = { data?: unknown; error?: { code: string; message: string } | null } | (() => never);

class FakeClient {
  calls: { fn: string; args: unknown }[] = [];
  replies = new Map<string, Reply[]>();
  reply(fn: string, ...replies: Reply[]) {
    this.replies.set(fn, replies);
    return this;
  }
  rpc(fn: string, args?: unknown) {
    this.calls.push({ fn, args: args ?? null });
    const queue = this.replies.get(fn) ?? [];
    const next = queue.length > 1 ? queue.shift() : queue[0];
    if (typeof next === 'function') return Promise.reject(new Error('offline'));
    return Promise.resolve({ data: next?.data ?? null, error: next?.error ?? null });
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

function setup() {
  const client = new FakeClient();
  const meta = new Meta();
  const api = new MembersApi({ client: client as unknown as SupabaseClient, meta, userId: ME, now: () => NOW });
  return { client, meta, api };
}

const linkReply = (token = TOKEN, id = INVITE) => ({ data: { invite_id: id, token, role: 'editor', expires_at: '2026-12-07T00:00:00Z', max_uses: 10 } });

describe('MembersApi — 편집 링크', () => {
  it('create_trip_link_invite에 여행 id만 보내고, 받은 토큰을 이 기기에 여행별로 기억해요', async () => {
    const { client, meta, api } = setup();
    client.reply('create_trip_link_invite', linkReply());
    const result = await api.createLinkInvite('trip_1');
    expect(client.calls).toEqual([{ fn: 'create_trip_link_invite', args: { p_trip_id: 'trip_1' } }]);
    expect(result).toEqual({ ok: true, data: { inviteId: INVITE, token: TOKEN, role: 'editor', expiresAt: '2026-12-07T00:00:00.000Z', maxUses: 10 } });
    expect(meta.data.get(`collab:links:${ME}`)).toEqual({ trip_1: result.ok ? result.data : null });
  });

  it('다시 만들면 기억도 새 링크로 바뀌어요 (서버가 이전 링크를 꺼요)', async () => {
    const { client, api } = setup();
    const second = 'b'.repeat(64);
    const secondId = 'dddddddd-0000-4000-8000-000000000004';
    client.reply('create_trip_link_invite', linkReply(), linkReply(second, secondId));
    await api.createLinkInvite('trip_1');
    await api.createLinkInvite('trip_1');
    client.reply('list_trip_invites', { data: [{ id: secondId, kind: 'link', role: 'editor', email: null, created_at: '2026-11-30T00:00:00Z', expires_at: '2026-12-07T00:00:00Z', max_uses: 10, uses: 0, usable: true }] });
    const stored = await api.getLinkInvite('trip_1');
    expect(stored.ok && stored.data?.token).toBe(second);
  });

  it('서버에서 꺼졌거나 기한이 지난 링크는 잊어요', async () => {
    const { client, meta, api } = setup();
    client.reply('create_trip_link_invite', linkReply());
    await api.createLinkInvite('trip_1');
    client.reply('list_trip_invites', { data: [] });
    expect(await api.getLinkInvite('trip_1')).toEqual({ ok: true, data: null });
    expect(meta.data.get(`collab:links:${ME}`)).toEqual({});

    client.reply('create_trip_link_invite', { data: { ...linkReply().data, expires_at: '2026-11-29T00:00:00Z' } });
    await api.createLinkInvite('trip_2');
    const callsBefore = client.calls.length;
    expect(await api.getLinkInvite('trip_2')).toEqual({ ok: true, data: null });
    expect(client.calls.length).toBe(callsBefore); // 기한이 지났으면 서버에 묻지도 않아요
  });

  it('서버에 닿지 못하면 기억한 링크를 그대로 보여 줘요', async () => {
    const { client, api } = setup();
    client.reply('create_trip_link_invite', linkReply());
    await api.createLinkInvite('trip_1');
    client.reply('list_trip_invites', () => {
      throw new Error('offline');
    });
    const result = await api.getLinkInvite('trip_1');
    expect(result.ok && result.data?.token).toBe(TOKEN);
  });

  it('끄면 revoke_trip_invite를 부르고, 기억한 링크면 함께 잊어요', async () => {
    const { client, meta, api } = setup();
    client.reply('create_trip_link_invite', linkReply());
    await api.createLinkInvite('trip_1');
    client.reply('revoke_trip_invite', { data: true });
    expect(await api.revokeInvite('trip_1', INVITE)).toEqual({ ok: true, data: true });
    expect(client.calls.at(-1)).toEqual({ fn: 'revoke_trip_invite', args: { p_invite_id: INVITE } });
    expect(meta.data.get(`collab:links:${ME}`)).toEqual({});
  });

  it('토큰 모양이 틀리면 서버에 보내지 않아요 (미리보기·참여)', async () => {
    const { client, api } = setup();
    expect(await api.previewInvite('../x')).toMatchObject({ ok: false, reason: 'invalid' });
    expect(await api.acceptInvite('A'.repeat(64))).toMatchObject({ ok: false, reason: 'invalid' });
    expect(client.calls).toEqual([]);
  });

  it('미리보기는 여행 이름·소유자 닉네임만 돌려줘요 (빈 닉네임은 멤버)', async () => {
    const { client, api } = setup();
    client.reply('get_trip_invite', { data: { ok: true, trip_title: '교토 가을', owner_name: '', role: 'editor', expires_at: '2026-12-07T00:00:00Z', already_member: false, full: false, owner_id: OWNER } });
    const result = await api.previewInvite(TOKEN);
    expect(client.calls).toEqual([{ fn: 'get_trip_invite', args: { p_token: TOKEN } }]);
    expect(result).toEqual({ ok: true, data: { tripTitle: '교토 가을', ownerName: '멤버', role: 'editor', expiresAt: '2026-12-07T00:00:00.000Z', alreadyMember: false, full: false } });
  });

  it('참여 실패 이유를 해요체 문장으로 바꿔요', async () => {
    const { client, api } = setup();
    for (const reason of ['invalid', 'expired', 'member_limit', 'rate_limited'] as const) {
      client.reply('accept_trip_invite', { data: { ok: false, reason } });
      expect(await api.acceptInvite(TOKEN)).toEqual({ ok: false, reason, error: COLLAB_MESSAGES[reason] });
    }
    client.reply('accept_trip_invite', { data: { ok: false, reason: 'weird' } });
    expect(await api.acceptInvite(TOKEN)).toMatchObject({ ok: false, reason: 'invalid' });
  });

  it('참여하면 주인·여행 id·역할을 돌려줘요 (주인 id는 소문자)', async () => {
    const { client, api } = setup();
    client.reply('accept_trip_invite', { data: { ok: true, owner_id: OWNER.toUpperCase(), trip_id: 'trip_9', role: 'editor', already_member: true } });
    expect(await api.acceptInvite(TOKEN)).toEqual({ ok: true, data: { ownerId: OWNER, tripId: 'trip_9', role: 'editor', alreadyMember: true } });
  });
});

describe('MembersApi — 이메일 초대', () => {
  it('주소를 정리해서(공백·대문자) 보내요. 형식이 틀리면 보내지 않아요', async () => {
    const { client, api } = setup();
    client.reply('invite_trip_member_by_email', { data: { ok: true, invite_id: INVITE } });
    expect(await api.inviteByEmail('trip_1', '  Friend@Example.COM ')).toEqual({ ok: true, data: { inviteId: INVITE } });
    expect(client.calls).toEqual([{ fn: 'invite_trip_member_by_email', args: { p_trip_id: 'trip_1', p_email: 'friend@example.com' } }]);
    expect(await api.inviteByEmail('trip_1', 'not-an-email')).toMatchObject({ ok: false, reason: 'invalid-email' });
    expect(client.calls).toHaveLength(1);
  });

  it('TD004(대기 20개)·TD002(내 여행 아님)·22023 invalid_email을 알맞은 이유로 바꿔요', async () => {
    const { client, api } = setup();
    client.reply('invite_trip_member_by_email', { error: { code: 'TD004', message: 'limit_reached' } });
    expect(await api.inviteByEmail('trip_1', 'a@b.co')).toEqual({ ok: false, reason: 'limit', error: COLLAB_MESSAGES.limit });
    client.reply('invite_trip_member_by_email', { error: { code: 'TD002', message: 'no_trip_access' } });
    expect(await api.inviteByEmail('trip_1', 'a@b.co')).toMatchObject({ ok: false, reason: 'no-access' });
    client.reply('invite_trip_member_by_email', { error: { code: '22023', message: 'invalid_email' } });
    expect(await api.inviteByEmail('trip_1', 'a@b.co')).toMatchObject({ ok: false, reason: 'invalid-email' });
    client.reply('invite_trip_member_by_email', { error: { code: '28000', message: 'not authenticated' } });
    expect(await api.inviteByEmail('trip_1', 'a@b.co')).toMatchObject({ ok: false, reason: 'auth' });
  });

  it('내 초대 목록은 모양이 맞는 줄만 받아요', async () => {
    const { client, api } = setup();
    client.reply('list_my_email_invites', {
      data: [
        { invite_id: INVITE, owner_id: OWNER, trip_id: 'trip_1', trip_title: '교토', owner_name: '민지', role: 'editor', created_at: '2026-11-29T00:00:00Z' },
        { invite_id: 'bad', owner_id: OWNER, trip_id: 'trip_2' },
      ],
    });
    const result = await api.listMyEmailInvites();
    expect(client.calls).toEqual([{ fn: 'list_my_email_invites', args: null }]);
    expect(result).toEqual({ ok: true, data: [{ inviteId: INVITE, ownerId: OWNER, tripId: 'trip_1', tripTitle: '교토', ownerName: '민지', role: 'editor', createdAt: '2026-11-29T00:00:00.000Z' }] });
  });

  it('받기·거절은 초대 id로 불러요', async () => {
    const { client, api } = setup();
    client.reply('accept_email_invite', { data: { ok: true, owner_id: OWNER, trip_id: 'trip_1', role: 'editor', already_member: false } });
    client.reply('decline_email_invite', { data: true });
    expect((await api.acceptEmailInvite(INVITE)).ok).toBe(true);
    expect(await api.declineEmailInvite(INVITE)).toEqual({ ok: true, data: true });
    expect(client.calls).toEqual([
      { fn: 'accept_email_invite', args: { p_invite_id: INVITE } },
      { fn: 'decline_email_invite', args: { p_invite_id: INVITE } },
    ]);
  });
});

describe('MembersApi — 멤버', () => {
  it('list_trip_members: 닉네임·역할·나·색. 잘못된 줄은 버려요', async () => {
    const { client, api } = setup();
    client.reply('list_trip_members', {
      data: [
        { user_id: OWNER, display_name: '소유자', role: 'owner', joined_at: '2026-11-01T00:00:00Z', is_me: false },
        { user_id: ME, display_name: '  ', role: 'editor', joined_at: null, is_me: true },
        { user_id: 'nope', display_name: 'x', role: 'editor' },
        { user_id: OTHER, display_name: '다른 멤버', role: 'admin', is_me: false },
      ],
    });
    const result = await api.listMembers(OWNER, 'trip_1');
    expect(client.calls).toEqual([{ fn: 'list_trip_members', args: { p_owner_id: OWNER, p_trip_id: 'trip_1' } }]);
    expect(result).toEqual({
      ok: true,
      data: [
        { userId: OWNER, nickname: '소유자', role: 'owner', joinedAt: '2026-11-01T00:00:00.000Z', isMe: false, color: presenceColor(OWNER) },
        { userId: ME, nickname: '멤버', role: 'editor', isMe: true, color: presenceColor(ME) },
        { userId: OTHER, nickname: '다른 멤버', role: 'editor', isMe: false, color: presenceColor(OTHER) },
      ],
    });
  });

  it('빼기·나가기 인자 모양과 TD003(역할) 오류', async () => {
    const { client, api } = setup();
    client.reply('remove_trip_member', { data: true });
    client.reply('leave_trip', { error: { code: 'TD003', message: 'role_forbidden' } });
    expect(await api.removeMember('trip_1', OTHER)).toEqual({ ok: true, data: true });
    expect(await api.leave(OWNER, 'trip_1')).toEqual({ ok: false, reason: 'forbidden', error: COLLAB_MESSAGES.forbidden });
    expect(client.calls).toEqual([
      { fn: 'remove_trip_member', args: { p_trip_id: 'trip_1', p_user_id: OTHER } },
      { fn: 'leave_trip', args: { p_owner_id: OWNER, p_trip_id: 'trip_1' } },
    ]);
  });

  it('네트워크 예외는 던지지 않고 network로 돌려줘요', async () => {
    const { client, api } = setup();
    client.reply('list_trip_members', () => {
      throw new Error('offline');
    });
    expect(await api.listMembers(OWNER, 'trip_1')).toEqual({ ok: false, reason: 'network', error: COLLAB_MESSAGES.network });
  });
});
