/**
 * 공유 일정 API — 탐색·공유 화면은 모드와 상관없이 이것 하나만 불러요.
 *
 * - 클라우드 모드(설정됨 + 로그인): Supabase RPC(list_public_shared, get_shared_by_token,
 *   publish_shared, copy_shared)와 reports·blocks 테이블을 써요. 비로그인이어도 공개 목록·링크 조회는 돼요.
 * - 로컬 모드(설정 안 됨, 또는 서버에 닿지 못함): 기기에 저장된 공유 일정(store.shared) + 함께 들어 있는
 *   샘플 공유 일정을 써요. 공유 "링크"는 이 기기에서만 열려요.
 * - 서버·기기에서 읽은 공유 일정은 남이 만든 것이므로 전부 sharedItinerarySchema로 검증해요(실패한 것은 버려요).
 * - 함수는 예외를 던지지 않고 `{ ok, data | error }`를 돌려줘요. error는 화면에 그대로 쓸 수 있는 해요체 문장이에요.
 */
import { useMemo } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { type SharedItinerary, newId, sharedItinerarySchema } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { useStore } from '../hooks';
import type { AppStore } from '../store';
import { getAuthState } from './auth';
import { getSupabase } from './client';
import { isCloudConfigured } from './config';
import { SAMPLE_SHARED } from '@/data/sampleShared';

export type SharedSort = 'recent' | 'short' | 'popular';

export interface SharedFilters {
  /** 다녀온 달 1~12 */
  month?: number | null;
  /** 동행(혼자·커플…) 또는 테마 한 단어 */
  style?: string | null;
  /** N일 이하 */
  maxDays?: number | null;
  /** 제목·도시·나라 검색 (대소문자·전각 무시) */
  query?: string;
  sort?: SharedSort;
  /** 저장한 일정만 */
  savedOnly?: boolean;
  limit?: number;
}

export type SharedMode = 'cloud' | 'local';

export type SharedResult<T> = { ok: true; data: T; mode: SharedMode } | { ok: false; error: string };

export interface SharedAuthor {
  id: string;
  name: string;
}

export interface SharedApi {
  /** 지금 어느 쪽과 이야기하는지 (화면 안내용) */
  readonly mode: SharedMode;
  list(filters?: SharedFilters): Promise<SharedResult<SharedItinerary[]>>;
  get(token: string): Promise<SharedResult<SharedItinerary | null>>;
  /** 공유 일정을 올려요. token·author·copies·createdAt은 무시하고 새로 정해요. */
  publish(shared: SharedItinerary): Promise<SharedResult<SharedItinerary>>;
  /**
   * 이미 올린 내 공유 일정의 내용을 고쳐요 (토큰·복사 수·처음 공유한 시각 유지).
   * 서버에 그 행이 없으면(다른 기기에서 멈춤 등) data가 null이에요 — 새로 올릴지는 부르는 쪽이 정해요.
   */
  update(token: string, shared: SharedItinerary): Promise<SharedResult<SharedItinerary | null>>;
  /** 내가 올린 공유 일정 전부 (공개·링크만). 로그인하지 않았으면 빈 목록이에요. */
  listMine(): Promise<SharedResult<SharedItinerary[]>>;
  unpublish(token: string): Promise<SharedResult<null>>;
  /** 복사할 일정을 돌려주고 복사 수를 세요. 실제 여행 만들기는 화면(도메인 함수)이 해요. */
  copy(token: string): Promise<SharedResult<SharedItinerary | null>>;
  report(token: string, reason: string): Promise<SharedResult<{ message: string }>>;
  block(author: SharedAuthor): Promise<SharedResult<null>>;
  unblock(authorId: string): Promise<SharedResult<null>>;
  /** 서버에 저장된 내 차단 목록 (로그인한 클라우드 빌드만). 그 밖에는 빈 목록이에요. */
  listBlocks(): Promise<SharedResult<{ id: string; name: string }[]>>;
}

// ───────────── 공통 도우미 ─────────────

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const TOKEN_RE = /^[A-Za-z0-9_-]{4,120}$/;

function validate(items: unknown[]): SharedItinerary[] {
  const out: SharedItinerary[] = [];
  for (const item of items) {
    const parsed = sharedItinerarySchema.safeParse(item);
    if (parsed.success) out.push(parsed.data);
  }
  return out;
}

function validateOne(item: unknown): SharedItinerary | null {
  const parsed = sharedItinerarySchema.safeParse(item);
  return parsed.success ? parsed.data : null;
}

function normalize(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('ko-KR').trim();
}

/** 필터·정렬 (로컬 모드 전부, 클라우드 모드의 저장 목록에 써요) */
export function filterShared(items: readonly SharedItinerary[], filters: SharedFilters, blockedIds: ReadonlySet<string>, savedTokens: ReadonlySet<string>): SharedItinerary[] {
  const query = filters.query ? normalize(filters.query) : '';
  const style = filters.style ? normalize(filters.style) : '';
  const out = items.filter((item) => {
    if (blockedIds.has(item.author.id)) return false;
    if (filters.savedOnly && !savedTokens.has(item.token)) return false;
    if (filters.month && Number(item.month.slice(5, 7)) !== filters.month) return false;
    if (filters.maxDays && item.days > filters.maxDays) return false;
    if (style && !normalize(item.companionStyle).includes(style) && !item.themes.some((theme) => normalize(theme).includes(style))) return false;
    if (query) {
      const haystack = normalize([item.title, ...item.destinations.flatMap((d) => [d.city, d.country])].join(' '));
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
  const sort = filters.sort ?? 'recent';
  out.sort((a, b) => {
    if (sort === 'short' && a.days !== b.days) return a.days - b.days;
    if (sort === 'popular' && a.copies !== b.copies) return b.copies - a.copies;
    if (a.month !== b.month) return a.month < b.month ? 1 : -1;
    return a.createdAt < b.createdAt ? 1 : -1;
  });
  return out.slice(0, Math.max(1, Math.min(filters.limit ?? 60, 200)));
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

export const NETWORK_ERROR = '서버에 연결하지 못했어요. 기기에 저장된 일정은 그대로예요.';
export const LOGIN_TO_SHARE = '공유 링크를 만들려면 로그인해 주세요. 기기의 여행은 그대로예요.';
export const LOGIN_TO_UNPUBLISH = '공유를 멈추려면 로그인해 주세요. 링크는 아직 열려 있어요.';
const INVALID_SHARE = '공유할 내용을 확인해 주세요. 제목·날짜·장소 중 비어 있는 곳이 있어요.';

/** 이 기기에서만 만든 공유 일정의 작성자 id (로그인·서버 없이 만든 것) */
const DEVICE_AUTHOR_ID = 'local';

/** 서버 행에서 읽는 열 (shared_to_json과 같은 값을 만들 때 써요) */
const SHARED_COLUMNS = 'token, owner_id, author_name, title, month, days, style, payload, visibility, origin_token, copies, created_at';

/** 서버가 정하는 값과 기기에서만 쓰는 값은 payload에 넣지 않아요 (publish_shared의 v_clean과 같아요) */
const NOT_IN_PAYLOAD = ['token', 'author', 'visibility', 'copies', 'createdAt', 'isSample', 'tripId'] as const;

/** 고칠 수 있는 열만 담은 update 값 (token·owner_id·copies·origin_token은 열 권한이 없어요) */
function toRowPatch(shared: SharedItinerary): Record<string, unknown> {
  const payload: Record<string, unknown> = { ...shared };
  for (const key of NOT_IN_PAYLOAD) delete payload[key];
  return {
    author_name: shared.author.name.slice(0, 40),
    title: shared.title,
    month: shared.month,
    days: shared.days,
    style: shared.companionStyle.slice(0, 20),
    payload,
    visibility: shared.visibility,
  };
}

/** 서버 행 → SharedItinerary (public.shared_to_json과 같은 모양). 검증에 실패하면 null. */
export function rowToShared(row: unknown): SharedItinerary | null {
  if (!row || typeof row !== 'object') return null;
  const r = row as Record<string, unknown>;
  const payload = r.payload && typeof r.payload === 'object' && !Array.isArray(r.payload) ? (r.payload as Record<string, unknown>) : {};
  const created = typeof r.created_at === 'string' ? new Date(r.created_at) : null;
  return validateOne({
    ...payload,
    token: r.token,
    title: r.title,
    month: r.month,
    days: r.days,
    author: { id: String(r.owner_id ?? ''), name: String(r.author_name ?? '') },
    visibility: r.visibility,
    copies: r.copies,
    isSample: false,
    createdAt: created && !Number.isNaN(created.getTime()) ? created.toISOString() : undefined,
  });
}

// ───────────── 로컬 구현 ─────────────

function localApi(store: AppStore): SharedApi {
  const all = (): SharedItinerary[] => {
    const own = validate(store.getState().shared);
    const tokens = new Set(own.map((item) => item.token));
    return [...own, ...SAMPLE_SHARED.filter((item) => !tokens.has(item.token))];
  };
  const prefs = () => store.getState().preferences;

  return {
    mode: 'local',
    async list(filters = {}) {
      const blocked = new Set(prefs().blockedAuthors.map((author) => author.id));
      const saved = new Set(prefs().savedShared);
      // 공개(public) 일정만 목록에 보여요. link 공유는 주소로만 열려요.
      const visible = all().filter((item) => item.visibility === 'public' || (filters.savedOnly && saved.has(item.token)));
      return { ok: true, data: filterShared(visible, filters, blocked, saved), mode: 'local' };
    },
    async get(token) {
      return { ok: true, data: all().find((item) => item.token === token) ?? null, mode: 'local' };
    },
    async publish(input) {
      // 같은 여행을 다시 내놓으면 기존 공유본을 고쳐요 (토큰 유지)
      const existing = input.tripId ? store.getState().shared.find((item) => item.tripId === input.tripId && item.author.id === 'local') : undefined;
      const draft = {
        ...input,
        token: existing?.token ?? newId('sh'),
        author: { id: 'local', name: input.author.name || prefs().name || '여행자' },
        copies: existing?.copies ?? 0,
        isSample: false,
        createdAt: existing?.createdAt ?? getNow().toISOString(),
      };
      const parsed = validateOne(draft);
      if (!parsed) return { ok: false, error: INVALID_SHARE };
      try {
        return { ok: true, data: store.putShared(parsed), mode: 'local' };
      } catch {
        return { ok: false, error: '공유 일정을 저장하지 못했어요. 이전 기록은 그대로예요.' };
      }
    },
    async update(token, input) {
      const existing = store.getState().shared.find((item) => item.token === token);
      if (!existing) return { ok: true, data: null, mode: 'local' };
      const parsed = validateOne({ ...input, token, author: existing.author, copies: existing.copies, createdAt: existing.createdAt, isSample: false });
      if (!parsed) return { ok: false, error: INVALID_SHARE };
      return { ok: true, data: store.putShared(parsed), mode: 'local' };
    },
    async listMine() {
      return { ok: true, data: validate(store.getState().shared).filter((item) => item.author.id === DEVICE_AUTHOR_ID), mode: 'local' };
    },
    async unpublish(token) {
      store.removeShared(token);
      return { ok: true, data: null, mode: 'local' };
    },
    async copy(token) {
      return { ok: true, data: all().find((item) => item.token === token) ?? null, mode: 'local' };
    },
    async report(token) {
      const item = all().find((shared) => shared.token === token);
      if (item?.isSample) return { ok: false, error: '샘플 일정은 신고 대상이 아니에요.' };
      return { ok: false, error: '신고는 클라우드에 연결한 뒤 보낼 수 있어요. 작성자를 차단하면 이 기기의 목록에서 바로 숨길 수 있어요.' };
    },
    async block(author) {
      blockLocally(store, author);
      return { ok: true, data: null, mode: 'local' };
    },
    async unblock(authorId) {
      unblockLocally(store, authorId);
      return { ok: true, data: null, mode: 'local' };
    },
    async listBlocks() {
      return { ok: true, data: [], mode: 'local' };
    },
  };
}

function blockLocally(store: AppStore, author: SharedAuthor): void {
  store.updatePreferences((prefs) =>
    prefs.blockedAuthors.some((item) => item.id === author.id)
      ? prefs
      : { ...prefs, blockedAuthors: [...prefs.blockedAuthors, { id: author.id.slice(0, 80), name: author.name.slice(0, 40) }] },
  );
}

function unblockLocally(store: AppStore, authorId: string): void {
  store.updatePreferences((prefs) => ({ ...prefs, blockedAuthors: prefs.blockedAuthors.filter((item) => item.id !== authorId) }));
}

// ───────────── 클라우드 구현 ─────────────

function cloudApi(store: AppStore, fallback: SharedApi): SharedApi {
  const client = (): Promise<SupabaseClient | null> => getSupabase();
  const signedIn = () => getAuthState().status === 'signed-in';
  /** 접속 표를 아직 받지 못했어요: 지금 물으면 내 링크 공유·차단 목록이 빠진 채로 와요 → 못 받은 것으로 답해요 */
  const waiting = () => getAuthState().kept === true;
  const prefs = () => store.getState().preferences;

  return {
    mode: 'cloud',
    async list(filters = {}) {
      const supabase = await client();
      if (!supabase || isOffline()) return fallback.list(filters);
      const blocked = new Set(prefs().blockedAuthors.map((author) => author.id));
      const saved = new Set(prefs().savedShared);
      try {
        if (filters.savedOnly) {
          const tokens = prefs().savedShared.filter((token) => TOKEN_RE.test(token)).slice(0, 50);
          const results = await Promise.all(tokens.map((token) => supabase.rpc('get_shared_by_token', { p_token: token })));
          const items = validate(results.map((result) => result.data));
          const samples = SAMPLE_SHARED.filter((item) => saved.has(item.token));
          return { ok: true, data: filterShared([...items, ...samples], filters, blocked, saved), mode: 'cloud' };
        }
        const { data, error } = await supabase.rpc('list_public_shared', {
          p_month: filters.month ?? null,
          p_style: filters.style || null,
          p_max_days: filters.maxDays ?? null,
          p_query: filters.query?.trim() || null,
          p_sort: filters.sort ?? 'recent',
          p_limit: Math.min(filters.limit ?? 60, 100),
          p_offset: 0,
        });
        if (error) throw error;
        // 서버도 차단 목록을 빼지만, 비로그인 차단(기기 설정)도 한 번 더 걸러요.
        const items = validate(Array.isArray(data) ? data : []).filter((item) => !blocked.has(item.author.id));
        return { ok: true, data: items, mode: 'cloud' };
      } catch {
        return fallback.list(filters);
      }
    },
    async get(token) {
      const sample = SAMPLE_SHARED.find((item) => item.token === token);
      if (sample) return { ok: true, data: sample, mode: 'cloud' };
      if (!TOKEN_RE.test(token)) return { ok: true, data: null, mode: 'cloud' };
      const supabase = await client();
      if (!supabase || isOffline()) return fallback.get(token);
      try {
        const { data, error } = await supabase.rpc('get_shared_by_token', { p_token: token });
        if (error) throw error;
        return { ok: true, data: data ? validateOne(data) : null, mode: 'cloud' };
      } catch {
        const local = await fallback.get(token);
        return local.ok && local.data ? local : { ok: false, error: NETWORK_ERROR };
      }
    },
    async publish(input) {
      const supabase = await client();
      if (!supabase) return { ok: false, error: NETWORK_ERROR };
      if (!signedIn()) return { ok: false, error: LOGIN_TO_SHARE };
      // 원래 여행 id(tripId)는 이 기기에서만 써요. 서버로 보내지 않아요.
      const { tripId, ...publicInput } = input;
      const checked = validateOne({ ...publicInput, createdAt: input.createdAt || getNow().toISOString() });
      if (!checked) return { ok: false, error: INVALID_SHARE };
      try {
        const { data, error } = await supabase.rpc('publish_shared', {
          p_payload: checked,
          p_visibility: checked.visibility,
          p_origin_token: checked.origin?.token ?? null,
        });
        if (error) throw error;
        const published = validateOne(data);
        if (!published) return { ok: false, error: '공유는 됐지만 결과를 읽지 못했어요. 내 공유 목록에서 확인해 주세요.' };
        store.putShared(tripId ? { ...published, tripId } : published); // 내 공유 목록(기기)에 남겨 둬요
        return { ok: true, data: published, mode: 'cloud' };
      } catch {
        return { ok: false, error: isOffline() ? '오프라인이에요. 연결된 뒤 다시 공유해 주세요.' : '공유하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
      }
    },
    async update(token, input) {
      const supabase = await client();
      if (!supabase) return { ok: false, error: NETWORK_ERROR };
      if (!signedIn()) return { ok: false, error: LOGIN_TO_SHARE };
      const { tripId, ...publicInput } = input;
      const checked = validateOne({ ...publicInput, token, createdAt: input.createdAt || getNow().toISOString() });
      if (!checked || !TOKEN_RE.test(token)) return { ok: false, error: INVALID_SHARE };
      try {
        const { data, error } = await supabase.from('shared_itineraries').update(toRowPatch(checked)).eq('token', token).select(SHARED_COLUMNS);
        if (error) throw error;
        const row: unknown = Array.isArray(data) ? data[0] : null;
        if (!row) return { ok: true, data: null, mode: 'cloud' };
        const updated = rowToShared(row);
        if (!updated) return { ok: false, error: '공유는 됐지만 결과를 읽지 못했어요. 내 공유 목록에서 확인해 주세요.' };
        store.putShared(tripId ? { ...updated, tripId } : updated);
        return { ok: true, data: updated, mode: 'cloud' };
      } catch {
        return { ok: false, error: isOffline() ? '오프라인이에요. 연결된 뒤 다시 공유해 주세요.' : '공유하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
      }
    },
    async listMine() {
      const supabase = await client();
      if (!supabase || isOffline() || waiting()) return { ok: false, error: NETWORK_ERROR };
      const uid = getAuthState().user?.id;
      if (!signedIn() || !uid) return { ok: true, data: [], mode: 'cloud' };
      try {
        const { data, error } = await supabase.from('shared_itineraries').select(SHARED_COLUMNS).eq('owner_id', uid).order('created_at', { ascending: false });
        if (error) throw error;
        const rows: unknown[] = Array.isArray(data) ? data : [];
        return { ok: true, data: rows.map(rowToShared).filter((item): item is SharedItinerary => item !== null), mode: 'cloud' };
      } catch {
        return { ok: false, error: NETWORK_ERROR };
      }
    },
    async unpublish(token) {
      // 이 기기에서만 만든 공유(로그인 전·클라우드 전)는 기기에서만 지워요
      const local = store.getState().shared.find((item) => item.token === token);
      if (local?.author.id === DEVICE_AUTHOR_ID) return fallback.unpublish(token);
      const supabase = await client();
      if (!supabase) return { ok: false, error: NETWORK_ERROR };
      // 로그인하지 않으면 서버의 링크를 닫을 수 없어요. 기기 기억만 지우면 링크가 열린 채로 "멈췄다"고 보이게 돼요.
      if (!signedIn()) return { ok: false, error: LOGIN_TO_UNPUBLISH };
      try {
        const { error } = await supabase.from('shared_itineraries').delete().eq('token', token);
        if (error) throw error;
        store.removeShared(token);
        return { ok: true, data: null, mode: 'cloud' };
      } catch {
        return { ok: false, error: '공유를 중지하지 못했어요. 링크는 아직 열려 있어요. 잠시 뒤 다시 시도해 주세요.' };
      }
    },
    async copy(token) {
      const sample = SAMPLE_SHARED.find((item) => item.token === token);
      if (sample) return { ok: true, data: sample, mode: 'cloud' };
      const supabase = await client();
      if (!supabase || isOffline()) return fallback.copy(token);
      try {
        const { data, error } = await supabase.rpc('copy_shared', { p_token: token });
        if (error) throw error;
        return { ok: true, data: data ? validateOne(data) : null, mode: 'cloud' };
      } catch {
        // 복사 수 세기에 실패해도 복사 자체는 막지 않아요
        return this.get(token);
      }
    },
    async report(token, reason) {
      if (SAMPLE_SHARED.some((item) => item.token === token)) return { ok: false, error: '샘플 일정은 신고 대상이 아니에요.' };
      const supabase = await client();
      if (!supabase) return { ok: false, error: NETWORK_ERROR };
      if (!signedIn()) return { ok: false, error: '신고하려면 로그인해 주세요.' };
      const text = reason.trim().slice(0, 300) || '부적절한 공개 내용';
      try {
        const { error } = await supabase.from('reports').insert({ shared_token: token, reason: text });
        // 같은 일정을 이미 신고했으면(고유 제약) 접수된 것으로 봐요
        if (error && error.code !== '23505') throw error;
        return { ok: true, data: { message: '신고가 접수됐어요. 확인한 뒤 조치할게요.' }, mode: 'cloud' };
      } catch {
        return { ok: false, error: '신고를 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
      }
    },
    async block(author) {
      blockLocally(store, author); // 기기에서는 바로 숨겨요
      const supabase = await client();
      if (!supabase || !signedIn() || !UUID_RE.test(author.id)) return { ok: true, data: null, mode: 'local' };
      try {
        const { error } = await supabase.from('blocks').insert({ blocked_id: author.id, blocked_name: author.name.slice(0, 40) });
        if (error && error.code !== '23505') throw error;
        return { ok: true, data: null, mode: 'cloud' };
      } catch {
        return { ok: true, data: null, mode: 'local' }; // 기기 차단은 이미 적용됐어요
      }
    },
    async unblock(authorId) {
      unblockLocally(store, authorId);
      const supabase = await client();
      if (!supabase || !signedIn() || !UUID_RE.test(authorId)) return { ok: true, data: null, mode: 'local' };
      try {
        const { error } = await supabase.from('blocks').delete().eq('blocked_id', authorId);
        if (error) throw error;
        return { ok: true, data: null, mode: 'cloud' };
      } catch {
        return { ok: false, error: '서버의 차단을 풀지 못했어요. 이 기기에서는 다시 보여요. 잠시 뒤 다시 시도해 주세요.' };
      }
    },
    async listBlocks() {
      const supabase = await client();
      if (!supabase || !signedIn()) return { ok: true, data: [], mode: 'local' };
      if (waiting()) return { ok: false, error: NETWORK_ERROR };
      try {
        const { data, error } = await supabase.from('blocks').select('blocked_id, blocked_name').order('created_at', { ascending: false });
        if (error) throw error;
        const rows: unknown[] = Array.isArray(data) ? data : [];
        const list: { id: string; name: string }[] = [];
        for (const row of rows) {
          const entry = row as { blocked_id?: unknown; blocked_name?: unknown };
          if (typeof entry.blocked_id === 'string' && entry.blocked_id) list.push({ id: entry.blocked_id, name: typeof entry.blocked_name === 'string' ? entry.blocked_name.slice(0, 40) : '' });
        }
        return { ok: true, data: list, mode: 'cloud' };
      } catch {
        return { ok: false, error: NETWORK_ERROR };
      }
    },
  };
}

// ───────────── 내보내기 ─────────────

/** 모드에 맞는 공유 API를 돌려줘요. 클라우드가 설정되지 않았으면 로컬 구현이에요 (SDK를 불러오지 않아요). */
export function getSharedApi(store: AppStore): SharedApi {
  const local = localApi(store);
  return isCloudConfigured() ? cloudApi(store, local) : local;
}

/** 화면용 훅 */
export function useSharedApi(): SharedApi {
  const store = useStore();
  return useMemo(() => getSharedApi(store), [store]);
}
