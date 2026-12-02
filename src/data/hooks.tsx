import { type ReactNode, createContext, useCallback, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { type PresenceColor, presenceColor } from '@/domain/collab';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, type Preferences, type SharedItinerary, type Trip, type TripRole } from '@/domain/types';
import { getNow, subscribeClock } from '@/platform/clock';
import type { AppState, AppStore } from './store';
import {
  type CollabMember,
  type CollabNotice,
  type CollabSnapshot,
  type EmailInvite,
  type LoadStatus,
  type RealtimeStatus,
  dismissCollabNotice,
  getCollab,
  isSharedTrip,
  openCollabTrip,
  setEditingField,
  subscribeCollab,
} from './supabase/collabState';
import { type CollabResult, MEMBER_NAME_FALLBACK } from './supabase/membersApi';

export { PROFILE_PHOTO_TRIP_ID } from '@/domain/types';

const StoreContext = createContext<AppStore | null>(null);

export function StoreProvider({ store, children }: { store: AppStore; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('StoreProvider가 필요해요');
  return store;
}

export function useAppState(): AppState {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export function useTrips(): Trip[] {
  return useAppState().trips;
}

export function useTrip(id: string | null | undefined): Trip | undefined {
  const trips = useTrips();
  return useMemo(() => (id ? trips.find((trip) => trip.id === id) : undefined), [trips, id]);
}

export function usePhotos(tripId?: string): PhotoMeta[] {
  const photos = useAppState().photos;
  // 프로필 배경(tripId 'profile')은 여행 사진이 아니라서 전체 목록에서 빼요.
  return useMemo(() => (tripId ? photos.filter((photo) => photo.tripId === tripId) : photos.filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID)), [photos, tripId]);
}

export function usePreferences(): Preferences {
  return useAppState().preferences;
}

export function useShared(): SharedItinerary[] {
  return useAppState().shared;
}

/** 현재 시각. 1분마다, 그리고 디버그 시각 이동 때 갱신돼요. */
export function useNow(): Date {
  const [now, setNow] = useState(() => getNow());
  useEffect(() => {
    const tick = () => setNow(getNow());
    const timer = setInterval(tick, 60_000);
    const unsubscribe = subscribeClock(tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

const urlCache = new Map<string, { url: string; refs: number }>();

/**
 * 사진 파일을 못 읽었을 때 다시 읽어 보는 최대 횟수. 사진 정보가 먼저 보이고 파일은 조금 뒤에 저장되기 때문에
 * (가져오기·흐름 저장), 못 읽은 채로 굳지 않게 저장이 끝날 때(save가 'saving'이 아니게 될 때)마다 한 번씩 다시 읽어요.
 */
export const IMAGE_RETRY_MAX = 5;

const ASSET_PATH_RE = /^\/(?:img|bg)\/[A-Za-z0-9_\-./]+$/;

/**
 * `asset:` 참조를 이 사이트의 정적 파일 주소로 바꿔요. `/img/`·`/bg/` 아래 파일만 받아요.
 * 같이 쓰는 여행은 다른 멤버가 쓴 값이라, `asset:https://…`·`asset://…` 같은 바깥 주소는 null(그리지 않음)이에요.
 */
export function assetUrlOf(ref: string): string | null {
  if (!ref.startsWith('asset:')) return null;
  const path = ref.slice(6);
  if (path.length > 200 || !ASSET_PATH_RE.test(path) || path.includes('..') || path.includes('//')) return null;
  return path;
}

/**
 * 이미지 참조를 화면에 쓸 주소로 바꿔요.
 * - `asset:/img/x.webp` → 정적 파일 주소
 * - `photo:<id>` → IndexedDB에 저장한 사진의 object URL
 * - `art:<seed>` 또는 없음 → null (CoverArt로 그려요)
 * 사진 파일이 아직 없으면 failed로 알리고, 저장이 끝나거나 사진 목록이 바뀌면 (최대 IMAGE_RETRY_MAX번) 다시 읽어요.
 */
export function useImageUrl(ref: string | undefined, variant: 'full' | 'thumb' = 'full'): { url: string | null; loading: boolean; failed: boolean } {
  const store = useStore();
  const photoId = ref?.startsWith('photo:') ? ref.slice(6) : null;
  const key = photoId ? `${photoId}:${variant}` : null;
  const [state, setState] = useState<{ key: string | null; url: string | null; failed: boolean }>({ key: null, url: null, failed: false });

  useEffect(() => {
    if (!photoId || !key) return;
    let cancelled = false;
    /** 이 화면이 캐시 항목을 하나 잡았는지 (잡은 것만 정리할 때 놓아요) */
    let acquired = false;
    let reading = false;
    let failed = false;
    let attempts = 0;
    // 읽기 시작한 뒤로 저장이 끝났거나 사진 목록이 바뀌었는지: 그럴 때만 다시 읽어요
    let dirty = false;
    let writing = store.getState().save === 'saving';
    let lastPhotos = store.getState().photos;
    let unsubscribe: (() => void) | null = null;
    const stopWatching = () => {
      unsubscribe?.();
      unsubscribe = null;
    };
    const take = (entry: { url: string; refs: number }) => {
      entry.refs += 1;
      acquired = true;
      stopWatching();
      setState({ key, url: entry.url, failed: false });
    };
    const retry = () => {
      // 쓰는 중이면 파일이 아직일 수 있어요: 쓰기가 끝날 때까지 기다려요
      if (cancelled || acquired || reading || !failed || !dirty || writing) return;
      if (attempts >= IMAGE_RETRY_MAX) {
        stopWatching();
        return;
      }
      read();
    };
    const fail = () => {
      failed = true;
      // 이미 실패로 보이고 있으면 같은 상태를 돌려줘서 다시 그리지 않아요
      setState((current) => (current.key === key && current.failed && current.url === null ? current : { key, url: null, failed: true }));
      retry();
    };
    function read() {
      const cached = urlCache.get(key as string);
      if (cached) {
        take(cached);
        return;
      }
      dirty = false;
      attempts += 1;
      reading = true;
      store.getPhotoBlob(photoId as string, variant).then(
        (blob) => {
          reading = false;
          if (cancelled) return;
          if (!blob) {
            fail();
            return;
          }
          const existing = urlCache.get(key as string);
          const entry = existing ?? { url: URL.createObjectURL(blob), refs: 0 };
          urlCache.set(key as string, entry);
          take(entry);
        },
        () => {
          reading = false;
          if (!cancelled) fail();
        },
      );
    }
    unsubscribe = store.subscribe(() => {
      const now = store.getState();
      if (now.photos !== lastPhotos) {
        lastPhotos = now.photos;
        dirty = true;
      }
      if (now.save === 'saving') writing = true;
      else if (writing) {
        writing = false;
        dirty = true;
      }
      retry();
    });
    read();
    return () => {
      cancelled = true;
      stopWatching();
      if (!acquired) return;
      const entry = urlCache.get(key);
      if (entry) {
        entry.refs -= 1;
        if (entry.refs <= 0) {
          // 바로 지우지 않고 잠깐 뒤에 지워요 (화면 전환 때 깜빡임 방지)
          setTimeout(() => {
            const latest = urlCache.get(key);
            if (latest && latest.refs <= 0) {
              URL.revokeObjectURL(latest.url);
              urlCache.delete(key);
            }
          }, 30_000);
        }
      }
    };
  }, [store, photoId, key, variant]);

  if (!ref) return { url: null, loading: false, failed: false };
  if (ref.startsWith('asset:')) {
    const url = assetUrlOf(ref);
    return { url, loading: false, failed: url === null };
  }
  if (photoId) {
    const ready = state.key === key;
    return { url: ready ? state.url : null, loading: !ready, failed: ready && state.failed };
  }
  return { url: null, loading: false, failed: false };
}

// ───────────── 같이 편집 ─────────────
// 상태는 ./supabase/collabState(SDK 없음)에서 읽고, 서버 일(초대·멤버·나가기)은 필요할 때 ./supabase/collab을 불러와요.

export type { CollabMember, CollabNotice, EmailInvite, LoadStatus, RealtimeStatus } from './supabase/collabState';
export type { PresenceColor, RecentChange } from '@/domain/collab';
export { NICKNAME_MAX, agoLabel, cleanNickname, detachedCopyName, fieldPath, presenceColor, recentChange } from '@/domain/collab';
export type { CollabFailure, CollabResult } from './supabase/membersApi';

function useCollabSlice<T>(select: (snapshot: ReturnType<typeof getCollab>) => T): T {
  return useSyncExternalStore(subscribeCollab, () => select(getCollab()), () => select(getCollab()));
}

export interface TripAccess {
  /** 이 여행에서 내 역할 (기기에만 있거나 내 여행이면 owner) */
  role: TripRole;
  /** 여행 주인 계정 id (로그인 전·기기에만 있으면 null) */
  ownerId: string | null;
  /** 같이 쓰는 여행인지 (남의 여행이거나, 내 여행에 멤버·초대가 있어요) */
  shared: boolean;
}

/** 여행의 같이 편집 역할. 편집자는 삭제·초대·게시 버튼을 숨겨요(서버도 막아요). */
export function useTripAccess(tripId: string | null | undefined): TripAccess {
  const id = tripId ?? '';
  const me = useCollabSlice((snapshot) => snapshot.me);
  const entry = useCollabSlice((snapshot) => snapshot.access[id]);
  const shared = useCollabSlice((snapshot) => (id ? isSharedTrip(snapshot, id) : false));
  return useMemo(() => (entry ? { role: entry.role, ownerId: entry.ownerId, shared: true } : { role: 'owner', ownerId: me, shared }), [entry, me, shared]);
}

/** 내가 소유자가 아닌(멤버로 참여한) 여행 id 모음. 공유 일정 게시처럼 소유자만 하는 일에서 빼요. */
export function useJoinedTripIds(): ReadonlySet<string> {
  const access = useCollabSlice((snapshot) => snapshot.access);
  return useMemo(() => new Set(Object.keys(access)), [access]);
}

/**
 * 내 여행을 함께 편집하는 다른 사람 수(나 빼고). 받은 멤버 목록이 있으면 그것으로, 없으면 기기에 기억한 값으로 세요.
 * 남의 여행이거나 같이 쓰지 않으면 0.
 */
export function useOtherMemberCount(tripId: string | null | undefined): number {
  const id = tripId ?? '';
  const joined = useCollabSlice((snapshot) => Boolean(snapshot.access[id]));
  const listed = useCollabSlice((snapshot) => {
    const entry = snapshot.members[id];
    return entry?.status === 'ready' ? entry.list.length : null;
  });
  const remembered = useCollabSlice((snapshot) => snapshot.ownShared[id] ?? 0);
  if (!id || joined) return 0;
  return Math.max(0, (listed ?? remembered) - 1);
}

/** 화면이 여행을 열고 있는 동안 표시해요 (멤버 목록·실시간 채널이 그 여행에만 열려요) */
function useOpenCollabTrip(tripId: string | null | undefined): void {
  useEffect(() => (tripId ? openCollabTrip(tripId) : undefined), [tripId]);
}

function loadCollab() {
  return import('./supabase/collab');
}

/** 여행 멤버 목록 (닉네임·역할·색). 화면에 있는 동안 받아 두고, 멤버가 바뀌면 다시 받아요. */
export function useTripMembers(tripId: string | null | undefined): { status: LoadStatus; members: CollabMember[]; error: string | null; refresh: () => void } {
  useOpenCollabTrip(tripId);
  const entry = useCollabSlice((snapshot) => (tripId ? snapshot.members[tripId] : undefined));
  const refresh = useCallback(() => {
    if (tripId) void loadCollab().then((collab) => collab.refreshMembers(tripId));
  }, [tripId]);
  return useMemo(() => ({ status: entry?.status ?? 'idle', members: entry?.list ?? EMPTY_MEMBERS, error: entry?.error ?? null, refresh }), [entry, refresh]);
}

const EMPTY_MEMBERS: CollabMember[] = [];

/**
 * 내가 소유자가 아닌(멤버로 참여한) 여행의 소유자 닉네임 ("○○님의 여행", docs/design/collab.md 2-3).
 * 내 여행이거나, 멤버 목록을 아직 받지 못했거나, 닉네임이 비어 있으면(목록에는 '멤버'로 와요) null.
 * 여행을 열지 않아서 실시간 채널·접속 표시가 생기지 않아요. 목록이 없으면 참여한 여행만 한 번 받아요
 * (같이 쓰지 않는 내 여행에는 멤버를 묻지 않아요).
 */
export function useTripOwnerName(tripId: string | null | undefined): string | null {
  const id = tripId ?? '';
  // 세션 준비 신호: 세션이 생기기 전에 effect가 돌았으면 생긴 뒤 다시 돌아요 (setCollabMe는 세션을 만든 뒤에 불러요)
  const me = useCollabSlice((snapshot) => snapshot.me);
  const joined = useCollabSlice((snapshot) => Boolean(id && snapshot.access[id]));
  // 화면이 연 여행은 연결부(collab.ts reconcile)가 받아요 → 겹쳐 부르지 않게 열리지 않은 여행만 여기서 받아요
  const loaded = useCollabSlice((snapshot) => Boolean(id && (snapshot.members[id] || snapshot.open[id])));
  const name = useCollabSlice((snapshot) => {
    if (!id || !snapshot.access[id]) return null;
    const nickname = snapshot.members[id]?.list.find((member) => member.role === 'owner' && !member.isMe)?.nickname.trim() ?? '';
    return nickname && nickname !== MEMBER_NAME_FALLBACK ? nickname : null;
  });
  useEffect(() => {
    // 목록에 참여한 여행이 많아도 동시에 2개까지만 받아요 (collab.ts refreshMembersQueued)
    if (me && joined && !loaded) void loadCollab().then((collab) => collab.refreshMembersQueued(id));
  }, [id, joined, loaded, me]);
  return joined ? name : null;
}

/** 내 이메일로 온 같이 편집 초대. 로그인했으면 처음 쓸 때 받아요. */
export function useMyEmailInvites(): { status: LoadStatus; invites: EmailInvite[]; error: string | null; refresh: () => void } {
  const me = useCollabSlice((snapshot) => snapshot.me);
  const state = useCollabSlice((snapshot) => snapshot.emailInvites);
  const refresh = useCallback(() => {
    void loadCollab().then((collab) => collab.refreshEmailInvites());
  }, []);
  useEffect(() => {
    if (me) refresh();
  }, [me, refresh]);
  return useMemo(() => ({ status: state.status, invites: state.list, error: state.error ?? null, refresh }), [state, refresh]);
}

export interface PresenceView {
  userId: string;
  nickname: string;
  color: PresenceColor;
  /** 편집 중인 칸 경로 (null이면 보기만) */
  field: string | null;
}

/** presence 표시를 오래된 것으로 볼 시간 (기기 시계가 조금 달라도 넉넉하게) */
const PRESENCE_STALE_MS = 15 * 60_000;

/**
 * 같이 쓰는 여행에서 다른 멤버가 편집 중인 칸. 화면에 있는 동안 실시간 채널이 열려요.
 * setEditingField(경로 | null)로 내가 편집 중인 칸을 알려요 (경로는 fieldPath로 만들어요).
 */
export function useTripPresence(tripId: string | null | undefined): { others: PresenceView[]; status: RealtimeStatus; setEditingField: (field: string | null) => void } {
  useOpenCollabTrip(tripId);
  const peers = useCollabSlice((snapshot) => (tripId ? snapshot.presence[tripId] : undefined));
  const members = useCollabSlice((snapshot) => (tripId ? snapshot.members[tripId]?.list : undefined));
  const status = useCollabSlice((snapshot) => (tripId ? (snapshot.realtime[tripId] ?? 'off') : 'off'));
  const now = useNow();
  const setField = useCallback((field: string | null) => {
    if (tripId) setEditingField(tripId, field);
  }, [tripId]);
  useEffect(() => () => {
    if (tripId) setEditingField(tripId, null);
  }, [tripId]);
  const others = useMemo(() => {
    if (!peers) return EMPTY_PRESENCE;
    const cutoff = new Date(now.getTime() - PRESENCE_STALE_MS).toISOString();
    const names = new Map((members ?? []).map((member) => [member.userId, member.nickname] as const));
    return peers
      .filter((peer) => !peer.at || peer.at >= cutoff)
      .map((peer) => ({ userId: peer.userId, nickname: names.get(peer.userId) ?? '멤버', color: presenceColor(peer.userId), field: peer.field }));
  }, [peers, members, now]);
  return { others, status, setEditingField: setField };
}

const EMPTY_PRESENCE: PresenceView[] = [];

/** 같이 쓰던 여행이 기기 사본으로 바뀐 알림 */
export function useCollabNotices(): { notices: CollabNotice[]; dismiss: (id: string) => void } {
  const notices = useCollabSlice((snapshot) => snapshot.notices);
  return useMemo(() => ({ notices, dismiss: dismissCollabNotice }), [notices]);
}

/**
 * 내 닉네임 (profiles.display_name). 로그인했으면 처음 쓸 때 받아요.
 * needsNickname: 받아 왔는데 비어 있어요 → 참여 화면에서 먼저 묻기(비어 있으면 멤버에게 "멤버"로 보여요).
 * save는 1~20자(앞뒤 공백 뺌)만 저장하고, 틀리면 `{ ok:false, reason:'invalid-nickname' }`이에요.
 */
export function useMyNickname(): {
  status: LoadStatus;
  /** 불러오기 전이면 null, 비어 있으면 '' */
  nickname: string | null;
  needsNickname: boolean;
  error: string | null;
  refresh: () => void;
  save: (nickname: string) => Promise<CollabResult<string>>;
} {
  const me = useCollabSlice((snapshot) => snapshot.me);
  const profile = useCollabSlice((snapshot) => snapshot.profile);
  const refresh = useCallback(() => {
    void loadCollab().then((collab) => collab.refreshNickname());
  }, []);
  const save = useCallback((nickname: string) => loadCollab().then((collab) => collab.saveNickname(nickname)), []);
  const idle = profile.status === 'idle';
  useEffect(() => {
    if (me && idle) refresh();
  }, [me, idle, refresh]);
  return useMemo(
    () => ({ status: profile.status, nickname: profile.nickname, needsNickname: profile.nickname === '', error: profile.error ?? null, refresh, save }),
    [profile, refresh, save],
  );
}

function useCollabSnapshot(): CollabSnapshot {
  return useSyncExternalStore(subscribeCollab, getCollab, getCollab);
}

/**
 * 같이 쓰는 여행 id 모음 (목록·홈·캘린더 칩). 네트워크 없이 기기에 기억한 값과 받아 둔 값으로 셈해요.
 * 여행 하나만 볼 때는 useTripAccess(id).shared와 같아요.
 */
export function useSharedTripIds(): ReadonlySet<string> {
  const snapshot = useCollabSnapshot();
  const trips = useTrips();
  return useMemo(() => new Set(trips.filter((trip) => isSharedTrip(snapshot, trip.id)).map((trip) => trip.id)), [snapshot, trips]);
}

/**
 * 회원탈퇴 경고용 숫자.
 * - owned: 내가 만든 같이 쓰는 여행(다른 멤버가 있는 내 여행) 중 이 기기에 있는 것
 * - joined: 내가 멤버로 참여한 여행 중 이 기기에 있는 것
 * - status: owned를 서버에서 다시 받은 상태. 'ready'가 아니면 owned는 기기에 기억한 값이라 모자랄 수 있어요(화면은 숫자 없는 문구).
 * 화면에 나오면 서버에서 한 번 다시 받아요.
 */
export function useSharedTripCounts(): { owned: number; joined: number; status: LoadStatus; refresh: () => void } {
  const me = useCollabSlice((snapshot) => snapshot.me);
  const ownShared = useCollabSlice((snapshot) => snapshot.ownShared);
  const access = useCollabSlice((snapshot) => snapshot.access);
  const status = useCollabSlice((snapshot) => snapshot.ownSharedStatus);
  const trips = useTrips();
  const refresh = useCallback(() => {
    void loadCollab().then((collab) => collab.refreshOwnShared());
  }, []);
  useEffect(() => {
    if (me) refresh();
  }, [me, refresh]);
  return useMemo(() => {
    const ids = new Set(trips.map((trip) => trip.id));
    const owned = Object.entries(ownShared).filter(([id, count]) => count > 1 && ids.has(id) && !access[id]).length;
    const joined = Object.keys(access).filter((id) => ids.has(id)).length;
    return { owned, joined, status, refresh };
  }, [trips, ownShared, access, status, refresh]);
}

type CollabModule = typeof import('./supabase/collab');

/** 같이 편집 서버 일 (초대·참여·멤버 빼기·나가기). 모두 `{ ok, data | error }`를 돌려주고 예외를 던지지 않아요. */
export interface CollabActions {
  createLinkInvite: CollabModule['createLinkInvite'];
  getLinkInvite: CollabModule['getLinkInvite'];
  revokeInvite: CollabModule['revokeInvite'];
  listInvites: CollabModule['listInvites'];
  inviteByEmail: CollabModule['inviteByEmail'];
  previewInvite: CollabModule['previewInvite'];
  acceptInvite: CollabModule['acceptInvite'];
  acceptEmailInvite: CollabModule['acceptEmailInvite'];
  declineEmailInvite: CollabModule['declineEmailInvite'];
  removeMember: CollabModule['removeMember'];
  leaveTrip: CollabModule['leaveTrip'];
  /** 사본을 내 계정에 올려요. 실제로 서버에 올라갔으면 true (오프라인·실패면 false) */
  uploadLocalCopy: (tripId: string) => Promise<boolean>;
  /** 내 닉네임 저장 (1~20자) */
  saveNickname: CollabModule['saveNickname'];
  /** id가 겹쳐 못 받은 같이 쓰는 여행: 이 기기의 내 여행을 새 id로 옮기고 받아요 (cloud status clashes) */
  resolveSkippedClash: CollabModule['resolveSkippedClash'];
}

const COLLAB_ACTIONS: CollabActions = {
  createLinkInvite: (...args) => loadCollab().then((collab) => collab.createLinkInvite(...args)),
  getLinkInvite: (...args) => loadCollab().then((collab) => collab.getLinkInvite(...args)),
  revokeInvite: (...args) => loadCollab().then((collab) => collab.revokeInvite(...args)),
  listInvites: (...args) => loadCollab().then((collab) => collab.listInvites(...args)),
  inviteByEmail: (...args) => loadCollab().then((collab) => collab.inviteByEmail(...args)),
  previewInvite: (...args) => loadCollab().then((collab) => collab.previewInvite(...args)),
  acceptInvite: (...args) => loadCollab().then((collab) => collab.acceptInvite(...args)),
  acceptEmailInvite: (...args) => loadCollab().then((collab) => collab.acceptEmailInvite(...args)),
  declineEmailInvite: (...args) => loadCollab().then((collab) => collab.declineEmailInvite(...args)),
  removeMember: (...args) => loadCollab().then((collab) => collab.removeMember(...args)),
  leaveTrip: (...args) => loadCollab().then((collab) => collab.leaveTrip(...args)),
  uploadLocalCopy: async (tripId) => {
    const collab = await loadCollab();
    await collab.uploadLocalCopy(tripId);
    return isUploaded(tripId);
  },
  saveNickname: (...args) => loadCollab().then((collab) => collab.saveNickname(...args)),
  resolveSkippedClash: (...args) => loadCollab().then((collab) => collab.resolveSkippedClash(...args)),
};

/** 내 계정의 서버에 이 여행이 있는지 (마지막으로 맞춘 서버 rev가 있으면 올라간 거예요) */
async function isUploaded(tripId: string): Promise<boolean> {
  try {
    const { getSyncSession } = await import('./supabase/sync');
    const active = getSyncSession();
    if (!active) return false;
    return (await active.sync.remoteRevOf({ ownerId: active.userId, id: tripId })) !== undefined;
  } catch {
    return false;
  }
}

export function useCollabActions(): CollabActions {
  return COLLAB_ACTIONS;
}
