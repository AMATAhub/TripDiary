/**
 * 같이 편집 멤버·초대 API (0005 RPC, supabase/README.md §8-2).
 * - 함수는 예외를 던지지 않고 `{ ok, data | error, reason }`을 돌려줘요. error는 화면에 그대로 쓸 수 있는 해요체 문장이에요.
 * - 서버에서 받은 값은 믿지 않고 모양을 확인해요(닉네임·제목 길이, 역할 값).
 * - 편집 링크의 원래 토큰은 만들 때 한 번만 와요(서버는 해시만). 만든 기기가 다시 복사할 수 있게 기기 메타에 여행별로 기억해요.
 *   다시 만들면 서버가 이전 링크를 끄므로 기억도 바꿔요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { MAX_TRIP_MEMBERS, NICKNAME_MAX, cleanNickname, isInviteToken, normalizeInviteEmail, presenceColor } from '@/domain/collab';
import { TRIP_ROLES, type TripRole } from '@/domain/types';
import { type CollabMember, type EmailInvite, linksKey } from './collabState';
import { COLLAB_ERRORS, errorCode } from './collabErrors';
import type { SyncMeta } from './sync';

export type CollabFailure =
  | 'invalid'
  | 'expired'
  | 'member_limit'
  | 'rate_limited'
  | 'no-access'
  | 'forbidden'
  | 'limit'
  | 'invalid-email'
  | 'auth'
  | 'network'
  | 'invalid-nickname'
  | 'clash-shared'
  | 'clash-missing';

export type CollabResult<T> = { ok: true; data: T } | { ok: false; error: string; reason: CollabFailure };

export const COLLAB_MESSAGES: Record<CollabFailure, string> = {
  invalid: '열 수 없는 초대예요. 초대한 사람에게 링크를 다시 받아 주세요.',
  expired: '끝난 초대예요(기한이 지났거나 꺼졌어요). 초대한 사람에게 새 링크를 받아 주세요.',
  member_limit: `이 여행은 이미 ${MAX_TRIP_MEMBERS}명이 함께 쓰고 있어요.`,
  rate_limited: '초대 링크를 너무 여러 번 시도했어요. 한 시간쯤 뒤에 다시 해 주세요.',
  'no-access': '이 여행에 접근할 수 없어요. 같이 쓰기가 끝났을 수 있어요.',
  forbidden: '이 여행에서는 할 수 없는 일이에요.',
  limit: '대기 중인 이메일 초대가 너무 많아요(20개). 받지 않은 초대를 정리해 주세요.',
  'invalid-email': '이메일 주소를 확인해 주세요.',
  auth: '로그인이 필요해요. 다시 로그인한 뒤 해 주세요.',
  network: '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.',
  'invalid-nickname': `닉네임은 1~${NICKNAME_MAX}자로 적어 주세요.`,
  'clash-shared': '이 기기의 여행도 멤버와 같이 쓰고 있어서 새 번호로 옮길 수 없어요. 이 기기의 기록은 그대로예요.',
  'clash-missing': '옮길 여행을 이 기기에서 찾지 못했어요. 이 기기의 기록은 그대로예요.',
};

const fail = <T>(reason: CollabFailure): CollabResult<T> => ({ ok: false, error: COLLAB_MESSAGES[reason], reason });

export interface LinkInvite {
  inviteId: string;
  token: string;
  role: TripRole;
  expiresAt: string;
  maxUses: number;
}

export interface TripInvite {
  id: string;
  kind: 'link' | 'email';
  role: TripRole;
  /** 이메일 초대의 주소 (소유자에게만 보여요) */
  email: string | null;
  createdAt: string;
  expiresAt: string | null;
  maxUses: number;
  uses: number;
  usable: boolean;
}

export interface InvitePreview {
  tripTitle: string;
  ownerName: string;
  role: TripRole;
  expiresAt: string | null;
  alreadyMember: boolean;
  full: boolean;
}

export interface AcceptedInvite {
  ownerId: string;
  tripId: string;
  role: TripRole;
  alreadyMember: boolean;
}

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const str = (value: unknown, max = 200): string => (typeof value === 'string' ? value.slice(0, max) : '');
const role = (value: unknown): TripRole => ((TRIP_ROLES as readonly string[]).includes(value as string) ? (value as TripRole) : 'editor');
const iso = (value: unknown): string | null => {
  if (typeof value !== 'string') return null;
  const date = new Date(value);
  return Number.isNaN(date.getTime()) ? null : date.toISOString();
};
/** 닉네임이 비어 있을 때 대신 넣는 글자 (hooks.tsx useTripOwnerName이 이 글자는 이름으로 쓰지 않아요) */
export const MEMBER_NAME_FALLBACK = '멤버';
const nickname = (value: unknown): string => str(value, 40).trim() || MEMBER_NAME_FALLBACK;

function reasonOf(value: unknown): CollabFailure {
  return value === 'expired' || value === 'member_limit' || value === 'rate_limited' ? value : 'invalid';
}

/** 서버 오류 → 실패 이유 */
export function failureOf(error: unknown): CollabFailure {
  const code = errorCode(error);
  if (code === COLLAB_ERRORS.noAccess) return 'no-access';
  if (code === COLLAB_ERRORS.forbidden) return 'forbidden';
  if (code === COLLAB_ERRORS.limit) return 'limit';
  if (code === '28000' || code === 'PGRST301' || code === '401') return 'auth';
  if (code === '22023' && /invalid_email/.test(String((error as { message?: unknown }).message ?? ''))) return 'invalid-email';
  return 'network';
}

function parseAccepted(data: unknown): CollabResult<AcceptedInvite> {
  const result = (data ?? {}) as Record<string, unknown>;
  if (result.ok !== true) return fail(reasonOf(result.reason));
  const ownerId = str(result.owner_id, 36).toLowerCase();
  const tripId = str(result.trip_id, 80);
  if (!UUID_RE.test(ownerId) || !tripId) return fail('invalid');
  return { ok: true, data: { ownerId, tripId, role: role(result.role), alreadyMember: result.already_member === true } };
}

export class MembersApi {
  constructor(
    private deps: {
      client: SupabaseClient;
      meta: SyncMeta;
      userId: string;
      now: () => Date;
    },
  ) {}

  private async call<T>(fn: string, args: Record<string, unknown> | undefined, parse: (data: unknown) => CollabResult<T>): Promise<CollabResult<T>> {
    try {
      const { data, error } = await this.deps.client.rpc(fn, args);
      if (error) return fail(failureOf(error));
      return parse(data);
    } catch {
      return fail('network');
    }
  }

  // ───────────── 편집 링크 ─────────────

  private async links(): Promise<Record<string, LinkInvite>> {
    return (await this.deps.meta.get<Record<string, LinkInvite>>(linksKey(this.deps.userId))) ?? {};
  }

  private async rememberLink(tripId: string, invite: LinkInvite | null): Promise<void> {
    const links = await this.links();
    if (invite) links[tripId] = invite;
    else delete links[tripId];
    await this.deps.meta.set(linksKey(this.deps.userId), links);
  }

  /** 새 편집 링크를 만들어요(이전 링크는 꺼져요). 내 여행이 서버에 있어야 해요. */
  async createLinkInvite(tripId: string): Promise<CollabResult<LinkInvite>> {
    const result = await this.call('create_trip_link_invite', { p_trip_id: tripId }, (data) => {
      const row = (data ?? {}) as Record<string, unknown>;
      const token = str(row.token, 64);
      const inviteId = str(row.invite_id, 36);
      const expiresAt = iso(row.expires_at);
      if (!isInviteToken(token) || !UUID_RE.test(inviteId) || !expiresAt) return fail<LinkInvite>('network');
      return { ok: true, data: { inviteId, token, role: role(row.role), expiresAt, maxUses: typeof row.max_uses === 'number' ? row.max_uses : 10 } };
    });
    if (result.ok) await this.rememberLink(tripId, result.data);
    return result;
  }

  /**
   * 이 기기에서 만든 편집 링크 (다시 복사용). 기한이 지났거나 서버에서 꺼졌으면 잊고 null이에요.
   * 서버에 닿지 못하면 기억한 값을 그대로 돌려줘요.
   */
  async getLinkInvite(tripId: string): Promise<CollabResult<LinkInvite | null>> {
    const stored = (await this.links())[tripId];
    if (!stored) return { ok: true, data: null };
    if (stored.expiresAt <= this.deps.now().toISOString()) {
      await this.rememberLink(tripId, null);
      return { ok: true, data: null };
    }
    const invites = await this.listInvites(tripId);
    if (!invites.ok) return invites.reason === 'network' ? { ok: true, data: stored } : invites;
    if (!invites.data.some((invite) => invite.id === stored.inviteId && invite.kind === 'link' && invite.usable)) {
      await this.rememberLink(tripId, null);
      return { ok: true, data: null };
    }
    return { ok: true, data: stored };
  }

  /** 초대를 꺼요 (링크·이메일). 이 기기가 기억한 링크면 함께 잊어요. */
  async revokeInvite(tripId: string, inviteId: string): Promise<CollabResult<boolean>> {
    const result = await this.call('revoke_trip_invite', { p_invite_id: inviteId }, (data) => ({ ok: true, data: data === true }));
    if (result.ok && (await this.links())[tripId]?.inviteId === inviteId) await this.rememberLink(tripId, null);
    return result;
  }

  /** 소유자만: 살아 있는 초대 목록 (토큰은 없어요) */
  async listInvites(tripId: string): Promise<CollabResult<TripInvite[]>> {
    return this.call('list_trip_invites', { p_trip_id: tripId }, (data) => ({
      ok: true,
      data: (Array.isArray(data) ? data : []).flatMap((raw): TripInvite[] => {
        const row = (raw ?? {}) as Record<string, unknown>;
        const id = str(row.id, 36);
        if (!UUID_RE.test(id) || (row.kind !== 'link' && row.kind !== 'email')) return [];
        return [
          {
            id,
            kind: row.kind,
            role: role(row.role),
            email: typeof row.email === 'string' ? row.email.slice(0, 254) : null,
            createdAt: iso(row.created_at) ?? '',
            expiresAt: iso(row.expires_at),
            maxUses: typeof row.max_uses === 'number' ? row.max_uses : 0,
            uses: typeof row.uses === 'number' ? row.uses : 0,
            usable: row.usable === true,
          },
        ];
      }),
    }));
  }

  /** 링크 미리보기 (여행 이름·소유자 닉네임만) */
  async previewInvite(token: string): Promise<CollabResult<InvitePreview>> {
    if (!isInviteToken(token)) return fail('invalid');
    return this.call('get_trip_invite', { p_token: token }, (data) => {
      const row = (data ?? {}) as Record<string, unknown>;
      if (row.ok !== true) return fail(reasonOf(row.reason));
      return {
        ok: true,
        data: {
          tripTitle: str(row.trip_title, 60),
          ownerName: nickname(row.owner_name),
          role: role(row.role),
          expiresAt: iso(row.expires_at),
          alreadyMember: row.already_member === true,
          full: row.full === true,
        },
      };
    });
  }

  /** 링크로 참여해요 */
  async acceptInvite(token: string): Promise<CollabResult<AcceptedInvite>> {
    if (!isInviteToken(token)) return fail('invalid');
    return this.call('accept_trip_invite', { p_token: token }, parseAccepted);
  }

  // ───────────── 이메일 초대 ─────────────

  /** 소유자만. 메일은 보내지 않아요. 그 주소로 로그인하면 초대가 보여요(가입 여부는 드러나지 않아요). */
  async inviteByEmail(tripId: string, email: string): Promise<CollabResult<{ inviteId: string }>> {
    const clean = normalizeInviteEmail(email);
    if (!clean) return fail('invalid-email');
    return this.call('invite_trip_member_by_email', { p_trip_id: tripId, p_email: clean }, (data) => {
      const row = (data ?? {}) as Record<string, unknown>;
      const inviteId = str(row.invite_id, 36);
      return row.ok === true && UUID_RE.test(inviteId) ? { ok: true, data: { inviteId } } : fail('network');
    });
  }

  /** 내 인증된 이메일로 온 대기 중인 초대 */
  async listMyEmailInvites(): Promise<CollabResult<EmailInvite[]>> {
    return this.call('list_my_email_invites', undefined, (data) => ({
      ok: true,
      data: (Array.isArray(data) ? data : []).flatMap((raw): EmailInvite[] => {
        const row = (raw ?? {}) as Record<string, unknown>;
        const inviteId = str(row.invite_id, 36);
        const ownerId = str(row.owner_id, 36).toLowerCase();
        const tripId = str(row.trip_id, 80);
        if (!UUID_RE.test(inviteId) || !UUID_RE.test(ownerId) || !tripId) return [];
        return [{ inviteId, ownerId, tripId, tripTitle: str(row.trip_title, 60), ownerName: nickname(row.owner_name), role: role(row.role), createdAt: iso(row.created_at) ?? '' }];
      }),
    }));
  }

  async acceptEmailInvite(inviteId: string): Promise<CollabResult<AcceptedInvite>> {
    if (!UUID_RE.test(inviteId)) return fail('invalid');
    return this.call('accept_email_invite', { p_invite_id: inviteId }, parseAccepted);
  }

  async declineEmailInvite(inviteId: string): Promise<CollabResult<boolean>> {
    if (!UUID_RE.test(inviteId)) return fail('invalid');
    return this.call('decline_email_invite', { p_invite_id: inviteId }, (data) => ({ ok: true, data: data === true }));
  }

  // ───────────── 멤버 ─────────────

  /** 소유자가 맨 앞, 나머지는 들어온 순서. 닉네임만 (이메일 없음) */
  async listMembers(ownerId: string, tripId: string): Promise<CollabResult<CollabMember[]>> {
    return this.call('list_trip_members', { p_owner_id: ownerId, p_trip_id: tripId }, (data) => ({
      ok: true,
      data: (Array.isArray(data) ? data : []).flatMap((raw): CollabMember[] => {
        const row = (raw ?? {}) as Record<string, unknown>;
        const userId = str(row.user_id, 36).toLowerCase();
        if (!UUID_RE.test(userId)) return [];
        const joinedAt = iso(row.joined_at);
        return [{ userId, nickname: nickname(row.display_name), role: role(row.role), ...(joinedAt ? { joinedAt } : {}), isMe: row.is_me === true || userId === this.deps.userId.toLowerCase(), color: presenceColor(userId) }];
      }),
    }));
  }

  /** 소유자만: 멤버를 빼요 */
  async removeMember(tripId: string, userId: string): Promise<CollabResult<boolean>> {
    if (!UUID_RE.test(userId)) return fail('invalid');
    return this.call('remove_trip_member', { p_trip_id: tripId, p_user_id: userId }, (data) => ({ ok: true, data: data === true }));
  }

  /** 멤버 본인이 나가요 (소유자는 못 나가요) */
  async leave(ownerId: string, tripId: string): Promise<CollabResult<boolean>> {
    return this.call('leave_trip', { p_owner_id: ownerId, p_trip_id: tripId }, (data) => ({ ok: true, data: data === true }));
  }

  /**
   * 내 여행 중 다른 멤버가 있는 것: 여행 id → 멤버 수(나 포함).
   * trip_members를 한 번 읽어요(RLS: 내가 주인인 여행의 멤버 줄은 보여요). 소유자 줄은 세지 않고 1을 더해요.
   */
  async listOwnedShared(): Promise<CollabResult<Record<string, number>>> {
    try {
      const { data, error } = await this.deps.client.from('trip_members').select('trip_id, role').eq('owner_id', this.deps.userId).neq('role', 'owner');
      if (error) return fail(failureOf(error));
      const counts: Record<string, number> = {};
      for (const raw of Array.isArray(data) ? data : []) {
        const tripId = str((raw as Record<string, unknown> | null)?.trip_id, 80);
        if (tripId) counts[tripId] = (counts[tripId] ?? 1) + 1;
      }
      return { ok: true, data: counts };
    } catch {
      return fail('network');
    }
  }

  // ───────────── 내 닉네임 (profiles.display_name, 본인 줄만 읽고 써요) ─────────────

  /** 내 닉네임. 비어 있으면 '' (멤버에게는 '멤버'로 보여요) */
  async getMyNickname(): Promise<CollabResult<string>> {
    try {
      const { data, error } = await this.deps.client.from('profiles').select('display_name').eq('id', this.deps.userId).maybeSingle();
      if (error) return fail(failureOf(error));
      return { ok: true, data: str((data as Record<string, unknown> | null)?.display_name, NICKNAME_MAX * 2).trim() };
    } catch {
      return fail('network');
    }
  }

  /** 내 닉네임을 바꿔요 (앞뒤 공백을 빼고 1~20자). 저장한 값을 돌려줘요 */
  async setMyNickname(value: string): Promise<CollabResult<string>> {
    const nickname = cleanNickname(value);
    if (!nickname) return fail('invalid-nickname');
    try {
      const { data, error } = await this.deps.client.from('profiles').update({ display_name: nickname }).eq('id', this.deps.userId).select('display_name');
      if (error) return fail(errorCode(error) === '23514' ? 'invalid-nickname' : failureOf(error));
      // 고친 줄이 없으면 프로필 줄이 없거나(가입 트리거 실패) 로그인이 풀렸어요
      if (!Array.isArray(data) || data.length === 0) return fail('auth');
      return { ok: true, data: nickname };
    } catch {
      return fail('network');
    }
  }
}
