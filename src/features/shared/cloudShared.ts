/**
 * 클라우드 빌드에서 공유 일정 화면이 서버를 쓰는 부분 (VITE_SUPABASE_URL·VITE_SUPABASE_ANON_KEY가 있을 때만).
 * - 공개 목록(list_public_shared)과 토큰으로 한 건(get_shared_by_token)을 받아 이 파일의 작은 저장소에 둬요.
 * - 서버 API(src/data/supabase/sharedApi.ts)는 처음 필요할 때 따로 불러와요. 클라우드가 없는 빌드에서는 아무것도 하지 않아요
 *   (요청도, 청크 내려받기도 없어요) — 화면은 지금처럼 기기에 저장된 공유 일정과 샘플만 써요.
 * - 서버에서 받은 일정은 sharedApi가 sharedItinerarySchema로 검증한 것만 들어와요.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { AppStore } from '@/data/store';
import type { SharedApi } from '@/data/supabase/sharedApi';
import { getAuthState, subscribeAuth } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import type { SharedItinerary } from '@/domain/types';

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** 서버에 올라간 공유 일정인지 (작성자 id가 계정 uuid). 기기에서만 만든 것은 'local', 샘플은 'sample'이에요. */
export function isCloudShared(shared: Pick<SharedItinerary, 'author'>): boolean {
  return UUID_RE.test(shared.author.id);
}

/** 지금 로그인한 계정이 올린 공유 일정인지 */
export function isMyCloudShared(shared: Pick<SharedItinerary, 'author'>): boolean {
  const user = getAuthState().user;
  return !!user && getAuthState().status === 'signed-in' && shared.author.id === user.id;
}

// ───────────── 서버 API 불러오기 ─────────────

let apiPromise: Promise<SharedApi | null> | null = null;

export function cloudSharedApi(store: AppStore): Promise<SharedApi | null> {
  if (!isCloudConfigured()) return Promise.resolve(null);
  apiPromise ??= import('@/data/supabase/sharedApi')
    .then(({ getSharedApi }) => getSharedApi(store))
    .catch(() => {
      apiPromise = null; // 청크를 못 받았어요(오프라인). 다음에 다시 시도해요.
      return null;
    });
  return apiPromise;
}

// ───────────── 받은 일정 저장소 ─────────────

interface CloudSharedState {
  /** 공개 목록. 아직 받지 않았으면 null */
  publicList: SharedItinerary[] | null;
  /** 토큰 → 일정. undefined = 아직 안 물어봄, 'loading' = 묻는 중, null = 서버에 없음(또는 못 읽음) */
  tokens: Readonly<Record<string, SharedItinerary | null | 'loading'>>;
}

let state: CloudSharedState = { publicList: null, tokens: {} };
const listeners = new Set<() => void>();

function setState(next: CloudSharedState): void {
  state = next;
  listeners.forEach((listener) => listener());
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

const getState = () => state;
const EMPTY: CloudSharedState = { publicList: null, tokens: {} };

let listLoading = false;

/** 공개 목록을 다시 받아요 (탐색 화면을 열 때, 공유·공유 중지 뒤). */
export async function refreshCloudPublic(store: AppStore): Promise<void> {
  if (listLoading) return;
  const api = await cloudSharedApi(store);
  if (!api) return;
  listLoading = true;
  try {
    const result = await api.list({ sort: 'recent', limit: 100 });
    // 서버에 닿지 못하면 sharedApi가 기기 목록으로 대신 답해요(mode 'local'). 그때는 서버 목록을 비워 두지 않고 그대로 둬요.
    if (result.ok && result.mode === 'cloud') setState({ ...state, publicList: result.data });
  } finally {
    listLoading = false;
  }
}

/** 토큰 하나를 서버에서 찾아요. 이미 찾았거나 찾는 중이면 다시 묻지 않아요. */
export async function fetchCloudToken(store: AppStore, token: string, force = false): Promise<SharedItinerary | null> {
  const known = state.tokens[token];
  if (!force && known !== undefined && known !== 'loading') return known;
  if (!force && known === 'loading') return null;
  setState({ ...state, tokens: { ...state.tokens, [token]: 'loading' } });
  const api = await cloudSharedApi(store);
  if (!api) {
    setState({ ...state, tokens: { ...state.tokens, [token]: null } });
    return null;
  }
  const result = await api.get(token);
  const found = result.ok ? result.data : null;
  setState({ ...state, tokens: { ...state.tokens, [token]: found } });
  return found;
}

/** 서버에서 지운(공유 중지) 일정을 받은 목록에서 빼요. */
export function forgetCloudShared(token: string): void {
  setState({ publicList: state.publicList?.filter((item) => item.token !== token) ?? null, tokens: { ...state.tokens, [token]: null } });
}

/** 방금 올린·바꾼 일정을 받은 목록에 반영해요. */
export function rememberCloudShared(shared: SharedItinerary): void {
  const rest = state.publicList?.filter((item) => item.token !== shared.token) ?? null;
  const publicList = rest && shared.visibility === 'public' ? [shared, ...rest] : rest;
  setState({ publicList, tokens: { ...state.tokens, [shared.token]: shared } });
}

/** 화면용: 받은 일정 저장소. 클라우드가 없는 빌드에서는 늘 비어 있어요. */
export function useCloudShared(): CloudSharedState {
  return useSyncExternalStore(subscribe, isCloudConfigured() ? getState : () => EMPTY, () => EMPTY);
}

/** 화면용: 열려 있는 동안 공개 목록을 받아 둬요 (로그인 상태가 바뀌면 차단 목록이 달라져서 다시 받아요). */
export function useCloudPublicList(store: AppStore): SharedItinerary[] | null {
  const cloud = useCloudShared();
  useEffect(() => {
    if (!isCloudConfigured()) return;
    void refreshCloudPublic(store);
    let last = getAuthState().status;
    return subscribeAuth(() => {
      const next = getAuthState().status;
      if (next !== last && (next === 'signed-in' || next === 'signed-out')) void refreshCloudPublic(store);
      last = next;
    });
  }, [store]);
  return cloud.publicList;
}

/** 화면용: 기기에 없는 토큰이면 서버에서 찾아요. 돌려주는 값: undefined = 찾는 중(또는 아직), null = 없음 */
export function useCloudToken(store: AppStore, token: string | null | undefined, enabled: boolean): SharedItinerary | null | undefined {
  const cloud = useCloudShared();
  const active = enabled && !!token && isCloudConfigured();
  useEffect(() => {
    if (active && token) void fetchCloudToken(store, token);
  }, [active, store, token]);
  if (!active || !token) return null;
  const value = cloud.tokens[token];
  return value === 'loading' ? undefined : value;
}
