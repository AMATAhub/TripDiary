/**
 * 공유 일정 화면 ↔ 서버(Supabase) 연결. 클라우드가 설정된 빌드에서만 api.ts의 훅이 불러요.
 * React 없이 동작해서 가짜 Supabase 클라이언트로 시험할 수 있어요 (tests/unit/data/sharedCloud.test.ts).
 *
 * 정한 규칙
 * - 작성자: 서버 공유의 author.id는 owner_id(로그인 계정 uid)예요. 로그인 전·클라우드 전에 기기에서만 만든 공유는 'local'이에요.
 * - 목록: 서버 공개 일정 + 샘플 + 기기 전용 공유를 토큰으로 겹치지 않게 합쳐요(서버 것이 이겨요).
 *   서버에 닿지 못하면 기기에 있는 일정으로 보여 주고 안내 문구(error)를 돌려줘요.
 * - 내가 공유한 일정: 로그인했으면 서버의 내 행 전부 + 기기 전용 공유. 기기에 기억해 둔 여행 id(tripId)를 붙여요.
 * - 공유하기·멈추기·링크 다시 만들기: 서버 공유는 로그인해야 해요. 기기 전용 공유는 지금처럼 기기에서 처리해요.
 */
import type { AppStore } from '@/data/store';
import { NETWORK_ERROR, type SharedApi } from '@/data/supabase/sharedApi';
import { SAMPLE_SHARED } from '@/data/sampleShared';
import { isBlocked, parseShared, tripToShared } from '@/domain/share';
import type { Preferences, SharedItinerary, Trip } from '@/domain/types';
import { LOCAL_AUTHOR_ID, type PublishOutcome, findPublished, invalidateShared, isMine, sharedLink } from './model';

/** 서버 목록은 한 번에 최대 100개까지 받아요 (list_public_shared의 상한) */
const LIST_LIMIT = 100;
const SAVED_FETCH_LIMIT = 50;

function valid(list: readonly unknown[]): SharedItinerary[] {
  return list.map(parseShared).filter((shared): shared is SharedItinerary => shared !== null);
}

function deviceOnly(list: readonly SharedItinerary[]): SharedItinerary[] {
  return list.filter((shared) => shared.author.id === LOCAL_AUTHOR_ID);
}

/** 앞에 있는 것이 이겨요 */
function dedupe(list: readonly SharedItinerary[]): SharedItinerary[] {
  const seen = new Set<string>();
  return list.filter((shared) => (seen.has(shared.token) ? false : (seen.add(shared.token), true)));
}

// ───────────── 목록 ─────────────

export interface CloudCatalogData {
  /** 서버 공개 일정. 서버에 닿지 못했으면 null */
  discover: SharedItinerary[] | null;
  /** 서버의 내 공유 일정 (로그아웃이면 []). 닿지 못했으면 null */
  mine: SharedItinerary[] | null;
  /** 저장한 토큰 중 위 목록에 없어서 따로 받아 온 것 */
  saved: SharedItinerary[];
  /** 서버에 닿지 못한 부분이 있으면 화면 안내 문구 */
  error: string | null;
}

export async function loadCloudCatalog(api: SharedApi, context: { signedIn: boolean; savedTokens: readonly string[]; local: readonly SharedItinerary[] }): Promise<CloudCatalogData> {
  const [listed, mineResult] = await Promise.all([api.list({ limit: LIST_LIMIT }), context.signedIn ? api.listMine() : Promise.resolve(null)]);
  // sharedApi.list는 서버에 닿지 못하면 기기 목록(mode 'local')으로 대신 돌려줘요 → 서버 결과가 아니에요
  const discover = listed.ok && listed.mode === 'cloud' ? listed.data : null;
  const mine = mineResult === null ? [] : mineResult.ok && mineResult.mode === 'cloud' ? mineResult.data : null;

  const known = new Set([...(discover ?? []), ...(mine ?? []), ...SAMPLE_SHARED, ...deviceOnly(context.local)].map((shared) => shared.token));
  const missing = context.savedTokens.filter((token) => !known.has(token)).slice(0, SAVED_FETCH_LIMIT);
  const fetched = await Promise.all(missing.map((token) => api.get(token)));
  const saved = fetched.flatMap((result) => (result.ok && result.data ? [result.data] : []));

  const failed = discover === null || mine === null || fetched.some((result) => !result.ok);
  return { discover, mine, saved, error: failed ? NETWORK_ERROR : null };
}

export interface CatalogLists {
  discover: SharedItinerary[];
  mine: SharedItinerary[];
  saved: SharedItinerary[];
  savedTokens: ReadonlySet<string>;
  blockedAuthors: Preferences['blockedAuthors'];
}

export function mergeCloudCatalog(input: {
  server: CloudCatalogData;
  local: readonly SharedItinerary[];
  preferences: Pick<Preferences, 'blockedAuthors' | 'savedShared'>;
  userId: string | null;
}): CatalogLists {
  const { server, preferences, userId } = input;
  const blocked = preferences.blockedAuthors;
  const local = valid(input.local);
  const device = deviceOnly(local);
  // 기기에서 올린 공유본은 원래 여행 id를 기억해요 (서버에는 보내지 않아요)
  const tripIds = new Map(local.flatMap((shared) => (shared.tripId ? [[shared.token, shared.tripId] as const] : [])));
  const withTripId = (shared: SharedItinerary): SharedItinerary => {
    const tripId = tripIds.get(shared.token);
    return tripId && !shared.tripId ? { ...shared, tripId } : shared;
  };

  const serverMine = server.mine ? server.mine.map(withTripId) : userId ? local.filter((shared) => shared.author.id === userId) : [];
  const mine = dedupe([...serverMine, ...device]);

  const pool = server.discover ? dedupe([...server.discover.map(withTripId), ...device, ...SAMPLE_SHARED]) : dedupe([...local, ...SAMPLE_SHARED]);
  const discover = pool.filter((shared) => shared.visibility === 'public' && !isBlocked(shared, blocked));

  const savedTokens = new Set(preferences.savedShared);
  const savedPool = dedupe([...(server.discover ?? []), ...(server.mine ?? []), ...server.saved, ...local, ...SAMPLE_SHARED]);
  const saved = savedPool.filter((shared) => savedTokens.has(shared.token) && !isBlocked(shared, blocked));

  return { discover, mine, saved, savedTokens, blockedAuthors: blocked };
}

// ───────────── 링크로 열기 ─────────────

export type FetchedShared = { kind: 'found'; shared: SharedItinerary } | { kind: 'missing' } | { kind: 'invalid' } | { kind: 'error'; message: string };

export async function fetchSharedCloud(api: SharedApi, token: string, local: readonly SharedItinerary[]): Promise<FetchedShared> {
  const sample = SAMPLE_SHARED.find((item) => item.token === token);
  if (sample) return { kind: 'found', shared: sample };
  // 기기에서만 만든 공유는 서버에 없어요 (이 기기에서만 열려요)
  const raw = local.find((item) => item.token === token && item.author.id === LOCAL_AUTHOR_ID);
  if (raw) {
    const shared = parseShared(raw);
    return shared ? { kind: 'found', shared } : { kind: 'invalid' };
  }
  const result = await api.get(token);
  if (!result.ok) return { kind: 'error', message: result.error };
  if (result.data) return { kind: 'found', shared: result.data };
  // 서버가 "없다"고 한 것과 서버에 닿지 못한 것(기기 목록에도 없음)은 달라요
  return result.mode === 'cloud' ? { kind: 'missing' } : { kind: 'error', message: NETWORK_ERROR };
}

/** 복사해 온 일정의 원본이 아직 열리는지. 확실히 없을 때만 false예요 (연결 오류면 true). */
export async function checkOriginCloud(api: SharedApi, token: string, local: readonly SharedItinerary[]): Promise<boolean> {
  const fetched = await fetchSharedCloud(api, token, local);
  return fetched.kind !== 'missing' && fetched.kind !== 'invalid';
}

// ───────────── 공유하기 ─────────────

export async function publishCloud(
  api: SharedApi,
  store: AppStore,
  trip: Trip,
  options: { visibility: SharedItinerary['visibility']; includeNotes: boolean },
  author: { name: string },
  userId: string | null,
  now: Date,
): Promise<PublishOutcome> {
  if (!userId) return { ok: false, reason: 'auth', message: '공유 링크를 만들려면 로그인해 주세요. 기기의 여행은 그대로예요.' };
  const existing = findPublished(store.getState().shared, trip.id, userId);
  const result = tripToShared(trip, { id: userId, name: author.name }, { token: existing?.token ?? 'pending', visibility: options.visibility, includeNotes: options.includeNotes, now });
  if (!result.ok) return result;
  const draft: SharedItinerary = { ...result.shared, tripId: trip.id };

  // 같은 여행을 다시 공유하면 서버 행을 고쳐요 (링크 유지). 서버에서 이미 지워졌으면 새로 올려요.
  let saved = existing && existing.author.id !== LOCAL_AUTHOR_ID ? await api.update(existing.token, draft) : null;
  if (saved && !saved.ok) return { ok: false, reason: 'error', message: saved.error };
  if (!saved?.data) {
    saved = await api.publish(draft);
    if (!saved.ok) return { ok: false, reason: 'error', message: saved.error };
  }
  const shared = saved.data;
  if (!shared) return { ok: false, reason: 'error', message: '공유하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
  // 옛 기억(기기 전용 공유본, 또는 서버에서 사라진 공유본)은 새 공유본으로 바꿔요
  if (existing && existing.token !== shared.token) store.removeShared(existing.token);
  invalidateShared();
  return { ok: true, shared: { ...shared, tripId: trip.id }, link: sharedLink(shared.token) };
}

// ───────────── 공유 멈추기 ─────────────

export type UnpublishResult = { ok: true; undo?: () => void } | { ok: false; message: string };

export async function unpublishCloud(api: SharedApi, store: AppStore, token: string, userId: string | null): Promise<UnpublishResult> {
  const local = store.getState().shared.find((item) => item.token === token);
  if (local?.author.id === LOCAL_AUTHOR_ID) {
    // 기기 전용 공유는 지금처럼 기기에서 지우고 되돌릴 수 있어요
    const undo = store.removeShared(token);
    invalidateShared();
    return { ok: true, undo: () => (undo(), invalidateShared()) };
  }
  if (!userId) return { ok: false, message: '공유를 멈추려면 로그인해 주세요. 링크는 아직 열려 있어요.' };
  const result = await api.unpublish(token);
  if (!result.ok) return { ok: false, message: result.error };
  invalidateShared();
  return { ok: true };
}

// ───────────── 링크 다시 만들기 ─────────────

export type ReissueResult = { kind: 'local' } | { kind: 'done'; shared: SharedItinerary; warning: string | null } | { kind: 'failed'; message: string };

const REISSUE_FAILED = '링크를 다시 만들지 못했어요. 이전 링크는 그대로예요.';

/**
 * 서버는 토큰을 바꿀 수 없어서(열 권한 없음) 같은 내용으로 새로 올리고 이전 행을 지워요.
 * 새 행이라 복사 수는 0부터 다시 세요.
 */
export async function reissueCloud(api: SharedApi, store: AppStore, token: string, userId: string | null): Promise<ReissueResult> {
  const local = store.getState().shared.find((item) => item.token === token);
  if (local?.author.id === LOCAL_AUTHOR_ID) return { kind: 'local' };
  if (!userId) return { kind: 'failed', message: '링크를 다시 만들려면 로그인해 주세요. 이전 링크는 그대로예요.' };
  const current = await api.get(token);
  if (!current.ok || !current.data || !isMine(current.data, userId) || current.data.isSample) return { kind: 'failed', message: current.ok ? REISSUE_FAILED : current.error };
  const created = await api.publish({ ...current.data, ...(local?.tripId ? { tripId: local.tripId } : {}) });
  if (!created.ok) return { kind: 'failed', message: created.error };
  const removed = await api.unpublish(token);
  if (store.getState().preferences.savedShared.includes(token)) {
    store.updatePreferences((p) => ({ ...p, savedShared: p.savedShared.map((id) => (id === token ? created.data.token : id)) }));
  }
  invalidateShared();
  return {
    kind: 'done',
    shared: created.data,
    warning: removed.ok ? null : '새 링크를 만들었지만 이전 링크를 닫지 못했어요. 내가 공유한 일정에서 이전 것을 멈춰 주세요.',
  };
}

// ───────────── 신고·복사 수 ─────────────

export async function reportCloud(api: SharedApi, token: string, reason: string): Promise<{ ok: boolean; message: string }> {
  const result = await api.report(token, reason);
  return result.ok ? { ok: true, message: result.data.message } : { ok: false, message: result.error };
}

/** 남의 서버 일정을 내 여행으로 복사했을 때 복사 수를 세요. 샘플·내 일정·기기 전용은 세지 않아요. 실패해도 복사는 이미 끝났어요. */
export async function countCopyCloud(api: SharedApi, shared: SharedItinerary, userId: string | null): Promise<void> {
  if (shared.isSample || isMine(shared, userId)) return;
  const result = await api.copy(shared.token);
  if (result.ok && result.mode === 'cloud') invalidateShared();
}
