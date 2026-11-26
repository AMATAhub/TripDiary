/**
 * 공유 일정의 로컬 데이터 원본.
 * 화면은 이 파일의 훅·함수만 불러요. 클라우드 빌드(VITE_SUPABASE_URL·VITE_SUPABASE_ANON_KEY 있음)에서는 ./cloudShared.ts가 서버의 공개 목록·링크를 더하고,
 * 서버에 올린 일정의 공유·중지·신고·차단·복사 수는 src/data/supabase/sharedApi.ts로 보내요. 클라우드가 없으면 모두 이 기기에서만 해요.
 *
 * 바꿔 끼울 때 지켜야 할 모양:
 *   useSharedCatalog(): SharedCatalog
 *   useSharedLookup(token): SharedLookup
 *   useSharedActions(): SharedActions   (publish / unpublish / copyToTrip / toggleSaved / blockAuthor / unblockAuthor / report / linkFor)
 */
import { useEffect, useMemo } from 'react';
import { useAppState, useNow, usePreferences, useShared, useStore } from '@/data/hooks';
import { isSignedInNow, useSignedIn } from '@/data/supabase/authState';
import { isCloudConfigured } from '@/data/supabase/config';
import { deviceTimeZone, dateInTimeZone } from '@/domain/date';
import { isBlocked, newShareToken, parseShared, sharedToTrip, tripToShared } from '@/domain/share';
import type { Preferences, SharedItinerary, Trip } from '@/domain/types';
import { useToast } from '@/ui';
import { SAMPLE_SHARED } from '@/data/sampleShared';
import { cloudSharedApi, fetchCloudToken, forgetCloudShared, isCloudShared, isMyCloudShared, rememberCloudShared, useCloudPublicList, useCloudShared, useCloudToken } from './cloudShared';

/** 이 기기 사용자를 공유 일정의 작성자로 부를 때 쓰는 id */
export const LOCAL_AUTHOR_ID = 'local';
const REPORTS_KEY = 'ttotteona:shared-reports';

/** 내가 공유한 일정: 이 기기에서 만든 것, 또는 지금 로그인한 계정이 서버에 올린 것 */
export function isMine(shared: Pick<SharedItinerary, 'author'>): boolean {
  return shared.author.id === LOCAL_AUTHOR_ID || isMyCloudShared(shared);
}

/** 이 여행으로 이미 공유한 내 공유본 (같은 여행을 다시 공유하면 이것을 고쳐요) */
export function findPublished(list: readonly SharedItinerary[], tripId: string): SharedItinerary | undefined {
  return list.find((shared) => shared.tripId === tripId && isMine(shared));
}

export function useLocalAuthor(): { id: string; name: string } {
  const name = usePreferences().name.trim();
  return { id: LOCAL_AUTHOR_ID, name: name || '이름 없는 여행자' };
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
}

export function useSharedCatalog(): SharedCatalog {
  const state = useAppState();
  const local = useShared();
  const preferences = usePreferences();
  const store = useStore();
  // 클라우드 빌드: 서버의 공개 목록과 저장한 링크 일정 (클라우드가 없으면 늘 비어 있어요)
  const cloudList = useCloudPublicList(store);
  const cloud = useCloudShared();
  const signedIn = useSignedIn(); // 로그인하면 서버에 올린 내 일정이 "내가 공유한 일정"으로 옮겨 가요
  useEffect(() => {
    if (!isCloudConfigured()) return;
    const known = new Set([...local.map((item) => item.token), ...SAMPLE_SHARED.map((item) => item.token), ...(cloudList ?? []).map((item) => item.token)]);
    preferences.savedShared.filter((token) => !known.has(token)).slice(0, 50).forEach((token) => void fetchCloudToken(store, token));
  }, [store, local, cloudList, preferences.savedShared]);
  return useMemo(() => {
    void signedIn;
    const blocked = preferences.blockedAuthors;
    const valid = local.map(parseShared).filter((shared): shared is SharedItinerary => shared !== null);
    const everything = [...valid, ...SAMPLE_SHARED.filter((sample) => !valid.some((item) => item.token === sample.token))];
    const fromServer = [...(cloudList ?? []), ...Object.values(cloud.tokens).filter((item): item is SharedItinerary => !!item && item !== 'loading')];
    for (const item of fromServer) if (!everything.some((known) => known.token === item.token)) everything.push(item);
    const visible = everything.filter((shared) => !isBlocked(shared, blocked));
    const savedTokens = new Set(preferences.savedShared);
    return {
      loading: state.status === 'loading',
      discover: visible.filter((shared) => shared.visibility === 'public'),
      mine: valid.filter(isMine),
      saved: visible.filter((shared) => savedTokens.has(shared.token)),
      savedTokens,
      blockedAuthors: blocked,
    };
  }, [state.status, local, preferences.blockedAuthors, preferences.savedShared, cloudList, cloud.tokens, signedIn]);
}

export type SharedLookup =
  | { state: 'loading' }
  | { state: 'missing' }
  | { state: 'invalid' }
  | { state: 'blocked'; shared: SharedItinerary }
  | { state: 'found'; shared: SharedItinerary; saved: boolean };

export function useSharedLookup(token: string | null): SharedLookup {
  const status = useAppState().status;
  const local = useShared();
  const preferences = usePreferences();
  const store = useStore();
  const found = token ? (local.find((item) => item.token === token) ?? SAMPLE_SHARED.find((sample) => sample.token === token)) : undefined;
  // 기기에 없는 토큰은 클라우드 빌드에서만 서버에 물어요 (undefined = 묻는 중, null = 없음)
  const remote = useCloudToken(store, token, status !== 'loading' && !found && token !== 'preview');
  useSignedIn();
  return useMemo(() => {
    if (status === 'loading') return { state: 'loading' };
    if (!token) return { state: 'missing' };
    const raw = found ?? remote;
    if (raw === undefined) return { state: 'loading' };
    if (!raw) return { state: 'missing' };
    const shared = parseShared(raw);
    if (!shared) return { state: 'invalid' };
    if (isBlocked(shared, preferences.blockedAuthors)) return { state: 'blocked', shared };
    return { state: 'found', shared, saved: preferences.savedShared.includes(shared.token) };
  }, [status, found, remote, token, preferences.blockedAuthors, preferences.savedShared]);
}

/**
 * 복사해 온 여행·공유본의 원본이 아직 열리는지. 원본 공유가 멈췄거나 없어졌으면 false.
 * 저장소를 읽는 동안에는 true로 두어 안내가 깜빡이지 않게 해요.
 */
export function useOriginAvailable(token: string | undefined): boolean {
  const status = useAppState().status;
  const local = useShared();
  const store = useStore();
  const found = token ? (local.find((item) => item.token === token) ?? SAMPLE_SHARED.find((sample) => sample.token === token)) : undefined;
  const remote = useCloudToken(store, token, status !== 'loading' && !found);
  if (!token || status === 'loading') return true;
  const raw = found ?? remote;
  if (raw === undefined) return true; // 서버에 묻는 중
  return !!raw && parseShared(raw) !== null;
}

/** 출처 줄에 쓰는 문구: 원본이 더 이상 공개되지 않을 때 */
export const ORIGIN_GONE_TEXT = '원본이 더 이상 공개되지 않아요';

// ───────────── 동작 ─────────────

export type PublishOutcome = { ok: true; shared: SharedItinerary; link: string } | { ok: false; reason: 'sample' | 'empty' };
/** 클라우드 공유: 로그인이 필요하거나(auth) 서버에 닿지 못할(server) 수 있어요. message는 화면에 그대로 쓰는 해요체 문장이에요. */
export type CloudPublishOutcome = PublishOutcome | { ok: false; reason: 'auth' | 'server'; message: string };

const CLOUD_NETWORK_ERROR = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요. 내 여행은 그대로예요.';

export interface SharedActions {
  /** 클라우드 빌드인지. 맞으면 공유는 publishCloud로 서버에 올려요(로그인 필요). */
  cloud: boolean;
  publish: (trip: Trip, options: { visibility: SharedItinerary['visibility']; includeNotes: boolean }) => PublishOutcome;
  /** 서버에 올려요. 같은 여행을 다시 올리면 기존 공유본을 고쳐요(링크 유지). */
  publishCloud: (trip: Trip, options: { visibility: SharedItinerary['visibility']; includeNotes: boolean }) => Promise<CloudPublishOutcome>;
  unpublish: (token: string) => void;
  /** 내 공유 일정의 링크를 새로 만들어요. 새 토큰으로 옮기고 이전 링크는 열리지 않아요. 내 일정이 아니면 null. */
  reissue: (token: string) => SharedItinerary | null;
  /** 새 여행을 만들어 저장해요. 시작일이 올바르지 않으면 예외를 던져요. */
  copyToTrip: (shared: SharedItinerary, startDate: string) => Trip;
  toggleSaved: (token: string) => void;
  blockAuthor: (author: { id: string; name: string }) => void;
  unblockAuthor: (authorId: string) => void;
  report: (shared: SharedItinerary, reason: string) => void;
  linkFor: (token: string) => string;
}

export function sharedLink(token: string): string {
  return new URL(`/shared/${encodeURIComponent(token)}`, window.location.origin).href;
}

export function useSharedActions(): SharedActions {
  const store = useStore();
  const toast = useToast();
  const now = useNow();
  const author = useLocalAuthor();

  return useMemo<SharedActions>(
    () => ({
      cloud: isCloudConfigured(),
      async publishCloud(trip, options) {
        if (!isSignedInNow()) return { ok: false, reason: 'auth', message: '공유 링크를 만들려면 로그인해 주세요. 내 여행은 그대로예요.' };
        const api = await cloudSharedApi(store);
        if (!api) return { ok: false, reason: 'server', message: CLOUD_NETWORK_ERROR };
        const existing = findPublished(store.getState().shared, trip.id);
        const result = tripToShared(trip, author, { token: existing?.token ?? 'pending', visibility: options.visibility, includeNotes: options.includeNotes, now });
        if (!result.ok) return result;
        const input = { ...result.shared, tripId: trip.id };
        const response = existing && isCloudShared(existing) ? await api.update(existing.token, input) : await api.publish(input);
        if (!response.ok) return { ok: false, reason: 'server', message: response.error };
        // 로그인 전에 이 기기에서만 만든 공유본은 서버 공유본으로 바꿔요 (내 공유 목록에 두 번 나오지 않게)
        if (existing && !isCloudShared(existing)) store.removeShared(existing.token);
        rememberCloudShared(response.data);
        return { ok: true, shared: response.data, link: sharedLink(response.data.token) };
      },
      publish(trip, options) {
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
      unpublish(token) {
        const item = store.getState().shared.find((shared) => shared.token === token);
        if (isCloudConfigured() && item && isCloudShared(item)) {
          // 서버 공유본: 서버에서 지운 뒤에만 기기 목록에서도 빼요 (되돌리기 없음 — 다시 공유하면 새 링크가 생겨요)
          void (async () => {
            if (!isSignedInNow()) return toast.error('공유를 멈추려면 로그인해 주세요. 링크는 아직 열려 있어요.');
            const api = await cloudSharedApi(store);
            const result = api ? await api.unpublish(token) : null;
            if (result?.ok) {
              forgetCloudShared(token);
              toast.show({ message: '공유를 멈췄어요. 이 주소로는 더 이상 열 수 없어요.' });
            } else toast.error(result && !result.ok ? result.error : CLOUD_NETWORK_ERROR);
          })();
          return;
        }
        const undo = store.removeShared(token);
        toast.undo('공유를 멈췄어요. 이 주소로는 더 이상 열 수 없어요.', undo);
      },
      reissue(token) {
        const current = store.getState().shared.find((item) => item.token === token);
        if (!current || !isMine(current)) return null;
        if (isCloudConfigured() && isCloudShared(current)) {
          // 서버 공유본: 같은 내용을 새 토큰으로 올리고 이전 것을 지워요 (토큰은 서버가 정해요)
          void (async () => {
            const api = await cloudSharedApi(store);
            const created = api ? await api.publish({ ...current, token: 'pending' }) : null;
            if (!api || !created?.ok) return toast.error(created && !created.ok ? created.error : CLOUD_NETWORK_ERROR);
            const removed = await api.unpublish(token);
            forgetCloudShared(token);
            rememberCloudShared(created.data);
            store.updatePreferences((p) => (p.savedShared.includes(token) ? { ...p, savedShared: p.savedShared.map((id) => (id === token ? created.data.token : id)) } : p));
            if (removed.ok) toast.show({ message: '새 링크를 만들었어요. 이전 링크는 더 이상 열리지 않아요.' });
            else toast.error('새 링크를 만들었지만 이전 링크를 닫지 못했어요. 이전 링크는 아직 열려 있어요.');
          })();
          return current;
        }
        let next = newShareToken();
        while (store.getState().shared.some((item) => item.token === next)) next = newShareToken();
        const created = store.putShared({ ...current, token: next });
        const restore = store.removeShared(token);
        const wasSaved = store.getState().preferences.savedShared.includes(token);
        if (wasSaved) {
          store.updatePreferences((p) => ({ ...p, savedShared: p.savedShared.map((id) => (id === token ? next : id)) }));
        }
        toast.undo('새 링크를 만들었어요. 이전 링크는 더 이상 열리지 않아요.', () => {
          restore();
          store.removeShared(next);
          if (wasSaved) store.updatePreferences((p) => ({ ...p, savedShared: p.savedShared.map((id) => (id === next ? token : id)) }));
        });
        return created;
      },
      copyToTrip(shared, startDate) {
        const trip = sharedToTrip(shared, startDate, now);
        store.putTrip(trip);
        const local = store.getState().shared.find((item) => item.token === shared.token);
        if (isCloudConfigured() && isCloudShared(shared)) {
          // 서버가 사용자당 한 번만 복사 수를 올려요. 실패해도 복사한 여행은 그대로예요.
          void cloudSharedApi(store).then((api) => api?.copy(shared.token));
        } else if (local) store.putShared({ ...local, copies: local.copies + 1 });
        return trip;
      },
      toggleSaved(token) {
        store.updatePreferences((p) => ({
          ...p,
          savedShared: p.savedShared.includes(token) ? p.savedShared.filter((id) => id !== token) : [...p.savedShared, token],
        }));
      },
      blockAuthor(target) {
        if (target.id === LOCAL_AUTHOR_ID || target.id === 'sample') return;
        store.updatePreferences((p) => (p.blockedAuthors.some((entry) => entry.id === target.id) ? p : { ...p, blockedAuthors: [...p.blockedAuthors, { id: target.id, name: target.name }] }));
        // 로그인했으면 서버에도 차단을 남겨요(다른 기기의 목록에서도 빠져요). 기기에서는 이미 숨겼어요.
        const server = isCloudConfigured() && isCloudShared({ author: target });
        if (server) void cloudSharedApi(store).then((api) => api?.block(target));
        toast.undo(`${target.name}님을 차단했어요. 이 작성자의 일정이 보이지 않아요.`, () => {
          store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== target.id) }));
          if (server) void cloudSharedApi(store).then((api) => api?.unblock(target.id));
        });
      },
      unblockAuthor(authorId) {
        store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== authorId) }));
        if (isCloudConfigured() && isCloudShared({ author: { id: authorId, name: '' } })) void cloudSharedApi(store).then((api) => api?.unblock(authorId));
      },
      report(shared, reason) {
        if (isCloudConfigured() && isCloudShared(shared)) {
          void (async () => {
            const api = await cloudSharedApi(store);
            const result = api ? await api.report(shared.token, reason) : null;
            if (result?.ok) toast.show({ message: result.data.message });
            else toast.error(result && !result.ok ? result.error : CLOUD_NETWORK_ERROR);
          })();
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
    }),
    [store, toast, now, author],
  );
}

/** 기기 시간대 기준 오늘 (복사 시작일 기본값 계산용) */
export function useDeviceToday(): string {
  const now = useNow();
  return dateInTimeZone(now, deviceTimeZone());
}
