/**
 * 공유 일정의 로컬 데이터 원본.
 * 화면은 이 파일의 훅·함수만 불러요. 클라우드 모드에서는 같은 모양의 src/data/supabase/sharedApi.ts로 바꿔 끼워요.
 *
 * 바꿔 끼울 때 지켜야 할 모양:
 *   useSharedCatalog(): SharedCatalog
 *   useSharedLookup(token): SharedLookup
 *   useSharedActions(): SharedActions   (publish / unpublish / copyToTrip / toggleSaved / blockAuthor / unblockAuthor / report / linkFor)
 */
import { useMemo } from 'react';
import { useAppState, useNow, usePreferences, useShared, useStore } from '@/data/hooks';
import { deviceTimeZone, dateInTimeZone } from '@/domain/date';
import { isBlocked, newShareToken, parseShared, sharedToTrip, tripToShared } from '@/domain/share';
import type { Preferences, SharedItinerary, Trip } from '@/domain/types';
import { useToast } from '@/ui';
import { SAMPLE_SHARED } from '@/data/sampleShared';

/** 이 기기 사용자를 공유 일정의 작성자로 부를 때 쓰는 id */
export const LOCAL_AUTHOR_ID = 'local';
const REPORTS_KEY = 'ttotteona:shared-reports';

export function isMine(shared: Pick<SharedItinerary, 'author'>): boolean {
  return shared.author.id === LOCAL_AUTHOR_ID;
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
  return useMemo(() => {
    const blocked = preferences.blockedAuthors;
    const valid = local.map(parseShared).filter((shared): shared is SharedItinerary => shared !== null);
    const everything = [...valid, ...SAMPLE_SHARED.filter((sample) => !valid.some((item) => item.token === sample.token))];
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
  }, [state.status, local, preferences.blockedAuthors, preferences.savedShared]);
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

// ───────────── 동작 ─────────────

export type PublishOutcome = { ok: true; shared: SharedItinerary; link: string } | { ok: false; reason: 'sample' | 'empty' };

export interface SharedActions {
  publish: (trip: Trip, options: { visibility: SharedItinerary['visibility']; includeNotes: boolean }) => PublishOutcome;
  unpublish: (token: string) => void;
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
        const undo = store.removeShared(token);
        toast.undo('공유를 멈췄어요. 이 주소로는 더 이상 열 수 없어요.', undo);
      },
      copyToTrip(shared, startDate) {
        const trip = sharedToTrip(shared, startDate, now);
        store.putTrip(trip);
        const local = store.getState().shared.find((item) => item.token === shared.token);
        if (local) store.putShared({ ...local, copies: local.copies + 1 });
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
        toast.undo(`${target.name}님을 차단했어요. 이 작성자의 일정이 보이지 않아요.`, () =>
          store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== target.id) })),
        );
      },
      unblockAuthor(authorId) {
        store.updatePreferences((p) => ({ ...p, blockedAuthors: p.blockedAuthors.filter((entry) => entry.id !== authorId) }));
      },
      report(shared, reason) {
        try {
          const raw = window.localStorage.getItem(REPORTS_KEY);
          const list: unknown = raw ? JSON.parse(raw) : [];
          const reports = Array.isArray(list) ? list.slice(-199) : [];
          reports.push({ token: shared.token, reason, at: now.toISOString() });
          window.localStorage.setItem(REPORTS_KEY, JSON.stringify(reports));
        } catch {
          // 저장하지 못해도 신고 흐름은 이어가요
        }
        toast.show({ message: '신고를 남겼어요. 확인하는 동안 이 일정은 차단하면 보이지 않아요.' });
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
