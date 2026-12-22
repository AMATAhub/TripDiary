/**
 * 공유 일정 화면이 부르는 훅. 화면은 이 파일의 훅·함수만 불러요.
 *
 * - 로컬 전용 빌드(클라우드 설정 없음): 기기에 저장된 공유 일정 + 샘플. 예전과 똑같이 동작하고 네트워크를 쓰지 않아요.
 * - 클라우드가 설정된 빌드(isCloudConfigured): 서버(src/data/supabase/sharedApi.ts)에서 목록·링크를 받고,
 *   공유하기·멈추기·신고·차단을 서버로 보내요. 합치기·작성자 규칙은 ./cloud.ts에 있어요.
 *
 * 모양:
 *   useSharedCatalog(): SharedCatalog          (loading · error · retry)
 *   useSharedLookup(token): SharedLookup       ('error' 상태는 클라우드에서만)
 *   useSharedActions(): SharedActions          (publish / unpublish / reissue / report는 Promise)
 *   useIsMine(): (shared) => boolean           (로그인했으면 계정 id로도 판단)
 */
import { useCallback, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { useAppState, useNow, usePreferences, useShared, useStore } from '@/data/hooks';
import { useAuth } from '@/data/supabase/auth';
import { isCloudConfigured } from '@/data/supabase/config';
import { useSharedApi } from '@/data/supabase/sharedApi';
import { deviceTimeZone, dateInTimeZone } from '@/domain/date';
import { isBlocked, newShareToken, parseShared, sharedToTrip, tripToShared } from '@/domain/share';
import type { Preferences, SharedItinerary, Trip } from '@/domain/types';
import { useToast } from '@/ui';
import { SAMPLE_SHARED } from '@/data/sampleShared';
import {
  type CloudCatalogData,
  type FetchedShared,
  checkOriginCloud,
  countCopyCloud,
  fetchSharedCloud,
  loadCloudCatalog,
  mergeCloudCatalog,
  publishCloud,
  reissueCloud,
  reportCloud,
  unpublishCloud,
} from './cloud';
import { LOCAL_AUTHOR_ID, type PublishOutcome, findPublished, getSharedVersion, invalidateShared, isMine, sharedLink, subscribeShared } from './model';

export { LOCAL_AUTHOR_ID, findPublished, isMine, sharedLink, type PublishOutcome } from './model';

const REPORTS_KEY = 'ttotteona:shared-reports';

export function useLocalAuthor(): { id: string; name: string } {
  const name = usePreferences().name.trim();
  return { id: LOCAL_AUTHOR_ID, name: name || '이름 없는 여행자' };
}

/** 로그인한 계정 id (로컬 전용 빌드·로그아웃이면 null) */
export function useUserId(): string | null {
  const auth = useAuth();
  return auth.status === 'signed-in' ? (auth.user?.id ?? null) : null;
}

/** 클라우드 빌드인데 로그인하지 않았는지 (공유하기 안내용) */
export function useNeedsSignIn(): boolean {
  const auth = useAuth();
  return isCloudConfigured() && auth.status !== 'signed-in';
}

/** 내 공유 일정인지 판단하는 함수 (로그인했으면 계정 id로도) */
export function useIsMine(): (shared: Pick<SharedItinerary, 'author'>) => boolean {
  const userId = useUserId();
  return useCallback((shared) => isMine(shared, userId), [userId]);
}

function useSharedVersion(): number {
  return useSyncExternalStore(subscribeShared, getSharedVersion, getSharedVersion);
}

/** 클라우드 요청을 보낼 준비가 됐는지 (기기 저장소와 로그인 상태를 다 읽었는지) */
function useCloudReady(): { enabled: boolean; ready: boolean; userId: string | null; kept: boolean } {
  const enabled = isCloudConfigured();
  const auth = useAuth();
  const status = useAppState().status;
  return { enabled, ready: enabled && auth.status !== 'loading' && status !== 'loading', userId: auth.status === 'signed-in' ? (auth.user?.id ?? null) : null, kept: auth.kept === true };
}

// ───────────── 목록 ─────────────

export interface SharedCatalog {
  loading: boolean;
  /** 둘러보기에 나오는 공개 일정 (차단한 작성자 제외, 내 공개 일정과 샘플 포함) */
  discover: SharedItinerary[];
  /** 내가 공유한 일정 (공개·링크만 모두) */
  mine: SharedItinerary[];
  /** 저장한 일정 (차단한 작성자 제외) */
  saved: SharedItinerary[];
  savedTokens: ReadonlySet<string>;
  blockedAuthors: Preferences['blockedAuthors'];
  /** 클라우드: 서버에 닿지 못해 기기에 있는 일정으로 보여 줄 때의 안내. 로컬 전용이면 언제나 null */
  error: string | null;
  /** 클라우드: 서버에서 다시 받아요 */
  retry: () => void;
}

const noop = () => undefined;

function useLocalCatalog(): SharedCatalog {
  const state = useAppState();
  const local = useShared();
  const preferences = usePreferences();
  return useMemo(() => {
    const blocked = preferences.blockedAuthors;
    const valid = local.map(parseShared).filter((shared): shared is SharedItinerary => shared !== null);
    const everything = [...valid, ...SAMPLE_SHARED.filter((sample) => !valid.some((item) => item.token === sample.token))];
    const visible = everything.filter((shared) => !isBlocked(shared, blocked));
    const savedTokens = new Set(preferences.savedShared);
    return {
      loading: state.status === 'loading',
      discover: visible.filter((shared) => shared.visibility === 'public'),
      mine: valid.filter((shared) => isMine(shared)),
      saved: visible.filter((shared) => savedTokens.has(shared.token)),
      savedTokens,
      blockedAuthors: blocked,
      error: null,
      retry: noop,
    };
  }, [state.status, local, preferences.blockedAuthors, preferences.savedShared]);
}

function useCloudCatalogData(): { data: CloudCatalogData | null; retry: () => void } {
  const store = useStore();
  const api = useSharedApi();
  const { ready, userId, kept } = useCloudReady();
  const version = useSharedVersion();
  const savedKey = usePreferences().savedShared.join('\n');
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ userId: string | null; data: CloudCatalogData } | null>(null);

  useEffect(() => {
    if (!ready) return;
    let cancelled = false;
    const state = store.getState();
    void loadCloudCatalog(api, { signedIn: userId !== null, savedTokens: state.preferences.savedShared, local: state.shared }).then((data) => {
      if (!cancelled) setResult({ userId, data });
    });
    return () => {
      cancelled = true;
    };
    // kept: 접속 표를 새로 받으면 내 공유까지 다시 받아요
  }, [ready, api, store, userId, kept, version, attempt, savedKey]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // 다른 계정으로 바뀌면 이전 계정의 목록을 보여 주지 않아요. 같은 계정의 다시 받기 중에는 이전 결과를 보여 줘요(깜빡임 없음).
  return { data: result && result.userId === userId ? result.data : null, retry };
}

export function useSharedCatalog(): SharedCatalog {
  const local = useLocalCatalog();
  const { enabled, userId } = useCloudReady();
  const remote = useCloudCatalogData();
  const state = useAppState();
  return useMemo(() => {
    if (!enabled) return local;
    if (local.loading || !remote.data) return { ...local, loading: true, retry: remote.retry };
    return {
      loading: false,
      ...mergeCloudCatalog({ server: remote.data, local: state.shared, preferences: state.preferences, userId }),
      error: remote.data.error,
      retry: remote.retry,
    };
  }, [enabled, local, remote.data, remote.retry, state.shared, state.preferences, userId]);
}

// ───────────── 한 건 ─────────────

export type SharedLookup =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'invalid' }
  /** 클라우드: 서버에 닿지 못했어요 (없다고 단정하지 않아요) */
  | { state: 'error'; message: string; retry: () => void }
  | { state: 'blocked'; shared: SharedItinerary }
  | { state: 'found'; shared: SharedItinerary; saved: boolean };

function useLocalLookup(token: string | null): SharedLookup {
  const status = useAppState().status;
  const local = useShared();
  const preferences = usePreferences();
  return useMemo(() => {
    if (status === 'loading') return { state: 'loading' };
    if (!token) return { state: 'missing' };
    const raw = local.find((item) => item.token === token) ?? SAMPLE_SHARED.find((sample) => sample.token === token);
    if (!raw) return { state: 'missing' };
    const shared = parseShared(raw);
    if (!shared) return { state: 'invalid' };
    if (isBlocked(shared, preferences.blockedAuthors)) return { state: 'blocked', shared };
    return { state: 'found', shared, saved: preferences.savedShared.includes(shared.token) };
  }, [status, local, token, preferences.blockedAuthors, preferences.savedShared]);
}

/** 'preview'는 공유 전 미리보기(서버에 없음)라 서버에 묻지 않아요 */
function asServerToken(token: string | null): string | null {
  return token && token !== 'preview' ? token : null;
}

function useCloudFetch(token: string | null): { fetched: FetchedShared | null; retry: () => void } {
  const store = useStore();
  const api = useSharedApi();
  const { ready } = useCloudReady();
  const version = useSharedVersion();
  const [attempt, setAttempt] = useState(0);
  const [result, setResult] = useState<{ token: string; fetched: FetchedShared } | null>(null);

  useEffect(() => {
    if (!ready || !token) return;
    let cancelled = false;
    void fetchSharedCloud(api, token, store.getState().shared).then((fetched) => {
      if (!cancelled) setResult({ token, fetched });
    });
    return () => {
      cancelled = true;
    };
  }, [ready, api, store, token, version, attempt]);

  const retry = useCallback(() => setAttempt((n) => n + 1), []);
  // 같은 토큰을 다시 받는 동안에는 이전 결과를 보여 줘요
  return { fetched: token && result?.token === token ? result.fetched : null, retry };
}

export function useSharedLookup(token: string | null): SharedLookup {
  const local = useLocalLookup(token);
  const enabled = isCloudConfigured();
  const serverToken = asServerToken(token);
  const { fetched, retry } = useCloudFetch(enabled ? serverToken : null);
  const preferences = usePreferences();
  return useMemo(() => {
    if (!enabled || !serverToken || local.state === 'loading') return local;
    if (!fetched) return { state: 'loading' };
    if (fetched.kind === 'missing' || fetched.kind === 'invalid') return { state: fetched.kind };
    if (fetched.kind === 'error') return { state: 'error', message: fetched.message, retry };
    if (isBlocked(fetched.shared, preferences.blockedAuthors)) return { state: 'blocked', shared: fetched.shared };
    return { state: 'found', shared: fetched.shared, saved: preferences.savedShared.includes(fetched.shared.token) };
  }, [enabled, serverToken, local, fetched, retry, preferences.blockedAuthors, preferences.savedShared]);
}

// 원본 확인은 여행 목록 카드마다 불릴 수 있어서 토큰별로 한 번만 물어요 (공유 동작 뒤에는 다시 물어요).
const originCache = new Map<string, Promise<boolean>>();
let originCacheVersion = -1;

function checkOriginCached(api: ReturnType<typeof useSharedApi>, token: string, local: readonly SharedItinerary[]): Promise<boolean> {
  if (originCacheVersion !== getSharedVersion()) {
    originCache.clear();
    originCacheVersion = getSharedVersion();
  }
  let pending = originCache.get(token);
  if (!pending) {
    pending = checkOriginCloud(api, token, local);
    originCache.set(token, pending);
  }
  return pending;
}

/**
 * 복사해 온 여행·공유본의 원본이 아직 열리는지. 원본 공유가 멈췄거나 없어졌으면 false.
 * 저장소를 읽는 동안(클라우드는 서버에 묻는 동안·닿지 못했을 때도)에는 true로 두어 안내가 깜빡이지 않게 해요.
 */
export function useOriginAvailable(token: string | undefined): boolean {
  const status = useAppState().status;
  const local = useShared();
  const store = useStore();
  const api = useSharedApi();
  const { enabled, ready } = useCloudReady();
  const version = useSharedVersion();
  const [remote, setRemote] = useState<{ token: string; available: boolean } | null>(null);

  useEffect(() => {
    if (!ready || !token) return;
    let cancelled = false;
    void checkOriginCached(api, token, store.getState().shared).then((available) => {
      if (!cancelled) setRemote({ token, available });
    });
    return () => {
      cancelled = true;
    };
  }, [ready, api, store, token, version]);

  if (!token || status === 'loading') return true;
  if (enabled) return remote?.token === token ? remote.available : true;
  const raw = local.find((item) => item.token === token) ?? SAMPLE_SHARED.find((sample) => sample.token === token);
  return !!raw && parseShared(raw) !== null;
}

/** 출처 줄에 쓰는 문구: 원본이 더 이상 공개되지 않을 때 */
export const ORIGIN_GONE_TEXT = '원본이 더 이상 공개되지 않아요';

// ───────────── 동작 ─────────────

export interface SharedActions {
  publish: (trip: Trip, options: { visibility: SharedItinerary['visibility']; includeNotes: boolean }) => Promise<PublishOutcome>;
  /** 공유를 멈추고 결과를 알림으로 알려요 */
  unpublish: (token: string) => Promise<void>;
  /** 내 공유 일정의 링크를 새로 만들어요. 새 토큰으로 옮기고 이전 링크는 열리지 않아요. 만들지 못했으면 null. */
  reissue: (token: string) => Promise<SharedItinerary | null>;
  /** 새 여행을 만들어 저장해요. 시작일이 올바르지 않으면 예외를 던져요. */
  copyToTrip: (shared: SharedItinerary, startDate: string) => Trip;
  toggleSaved: (token: string) => void;
  blockAuthor: (author: { id: string; name: string }) => void;
  unblockAuthor: (authorId: string) => void;
  /** 신고하고 결과를 알림으로 알려요 */
  report: (shared: SharedItinerary, reason: string) => Promise<void>;
  linkFor: (token: string) => string;
}

const UNPUBLISHED_TEXT = '공유를 멈췄어요. 이 주소로는 더 이상 열 수 없어요.';
const REISSUED_TEXT = '새 링크를 만들었어요. 이전 링크는 더 이상 열리지 않아요.';

export function useSharedActions(): SharedActions {
  const store = useStore();
  const toast = useToast();
  const now = useNow();
  const author = useLocalAuthor();
  const api = useSharedApi();
  const cloud = isCloudConfigured();
  const userId = useUserId();

  return useMemo<SharedActions>(() => {
    /** 기기 전용 공유의 링크 다시 만들기 (예전 그대로) */
    const reissueLocally = (token: string): SharedItinerary | null => {
      const current = store.getState().shared.find((item) => item.token === token);
      if (!current || !isMine(current)) return null;
      let next = newShareToken();
      while (store.getState().shared.some((item) => item.token === next)) next = newShareToken();
      const created = store.putShared({ ...current, token: next });
      const restore = store.removeShared(token);
      const wasSaved = store.getState().preferences.savedShared.includes(token);
      if (wasSaved) {
        store.updatePreferences((p) => ({ ...p, savedShared: p.savedShared.map((id) => (id === token ? next : id)) }));
      }
      toast.undo(REISSUED_TEXT, () => {
        restore();
        store.removeShared(next);
        if (wasSaved) store.updatePreferences((p) => ({ ...p, savedShared: p.savedShared.map((id) => (id === next ? token : id)) }));
      });
      return created;
    };

    return {
      async publish(trip, options) {
        if (cloud) return publishCloud(api, store, trip, options, author, userId, now);
        // 같은 여행을 다시 공유하면 새 링크를 만들지 않고 기존 공유본을 고쳐요 (토큰·복사 수·처음 공유한 시각 유지)
        const existing = findPublished(store.getState().shared, trip.id);
        const token = existing?.token ?? newShareToken();
        const result = tripToShared(trip, author, { token, visibility: options.visibility, includeNotes: options.includeNotes, now });
        if (!result.ok) return result;
        const shared = store.putShared({
          ...result.shared,
          tripId: trip.id,
          ...(existing ? { copies: existing.copies, createdAt: existing.createdAt } : {}),
        });
        return { ok: true, shared, link: sharedLink(shared.token) };
      },
      async unpublish(token) {
        if (!cloud) {
          const undo = store.removeShared(token);
          toast.undo(UNPUBLISHED_TEXT, undo);
          return;
        }
        const result = await unpublishCloud(api, store, token, userId);
        if (!result.ok) toast.error(result.message);
        else if (result.undo) toast.undo(UNPUBLISHED_TEXT, result.undo);
        // 서버에서 지운 공유는 되돌릴 수 없어요 (토큰을 서버가 정해서 같은 링크로 다시 열 수 없어요)
        else toast.show({ message: UNPUBLISHED_TEXT });
      },
      async reissue(token) {
        if (!cloud) return reissueLocally(token);
        const result = await reissueCloud(api, store, token, userId);
        if (result.kind === 'local') return reissueLocally(token);
        if (result.kind === 'failed') {
          toast.error(result.message);
          return null;
        }
        if (result.warning) toast.error(result.warning);
        else toast.show({ message: REISSUED_TEXT });
        return result.shared;
      },
      copyToTrip(shared, startDate) {
        const trip = sharedToTrip(shared, startDate, now);
        store.putTrip(trip);
        const local = store.getState().shared.find((item) => item.token === shared.token);
        if (local && (!cloud || local.author.id === LOCAL_AUTHOR_ID)) store.putShared({ ...local, copies: local.copies + 1 });
        else if (cloud) void countCopyCloud(api, shared, userId);
        return trip;
      },
      toggleSaved(token) {
        store.updatePreferences((p) => ({
          ...p,
          savedShared: p.savedShared.includes(token) ? p.savedShared.filter((id) => id !== token) : [...p.savedShared, token],
        }));
      },
      blockAuthor(target) {
        if (target.id === LOCAL_AUTHOR_ID || target.id === 'sample' || target.id === userId) return;
        if (cloud) {
          // 기기 차단은 바로 적용되고, 로그인했으면 서버(blocks)에도 남겨요
          void api.block(target).then(invalidateShared);
          toast.undo(`${target.name}님을 차단했어요. 이 작성자의 일정이 보이지 않아요.`, () =>
            void api.unblock(target.id).then((result) => {
              if (!result.ok) toast.error(result.error);
              invalidateShared();
            }),
          );
          return;
        }
        store.updatePreferences((p) => (p.blockedAuthors.some((entry) => entry.id === target.id) ? p : { ...p, blockedAuthors: [...p.blockedAuthors, { id: target.id, name: target.name }] }));
        toast.undo(`${target.name}님을 차단했어요. 이 작성자의 일정이 보이지 않아요.`, () =>
          store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== target.id) })),
        );
      },
      unblockAuthor(authorId) {
        if (cloud) {
          void api.unblock(authorId).then((result) => {
            if (!result.ok) toast.error(result.error);
            invalidateShared();
          });
          return;
        }
        store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== authorId) }));
      },
      async report(shared, reason) {
        if (cloud) {
          const result = await reportCloud(api, shared.token, reason);
          if (result.ok) toast.show({ message: result.message });
          else toast.error(result.message);
          return;
        }
        try {
          const raw = window.localStorage.getItem(REPORTS_KEY);
          const list: unknown = raw ? JSON.parse(raw) : [];
          const reports = Array.isArray(list) ? list.slice(-199) : [];
          reports.push({ token: shared.token, reason, at: now.toISOString() });
          window.localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
        } catch {
          // 저장하지 못해도 신고 흐름은 이어가요
        }
        toast.show({ message: '신고를 보냈어요. 확인 후 처리할게요.' });
      },
      linkFor: sharedLink,
    };
  }, [store, toast, now, author, api, cloud, userId]);
}

/** 기기 시간대 기준 오늘 (복사 시작일 기본값 계산용) */
export function useDeviceToday(): string {
  const now = useNow();
  return dateInTimeZone(now, deviceTimeZone());
}
