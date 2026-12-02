/**
 * 같이 편집 연결부: 멤버·초대 API(membersApi)와 실시간(realtime)을 동기화(sync.ts)와 화면 상태(collabState)에 이어요.
 * 화면은 @/data/hooks의 훅(useTripMembers·useTripPresence·useCollabActions …)으로만 써요. 이 파일은 그 훅이 필요할 때 불러와요.
 *
 * - 열린 여행마다 멤버 목록을 한 번 받아(내 여행이면 같이 쓰는지 알려고) 같이 쓰는 여행이면 실시간 채널을 열어요.
 * - 내가 편집 중인 칸(collabState.editing)을 presence로 보내요.
 * - 서버 신호를 받으면 그 여행만 다시 받아요. 내가 쓴 것의 메아리(updated_by = 나, rev = 마지막으로 맞춘 값)는 건너뛰어요.
 * - 내 여행에 다른 멤버가 있는지 기기 메타(collab:shared:<계정>)에 기억해요(목록 칩·탈퇴 경고). 켤 때 한 번, 멤버 목록을 받을 때마다 고쳐요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { joinUrl } from '@/domain/collab';
import { getNow } from '@/platform/clock';
import type { AppStore } from '../store';
import {
  getCollab,
  isSharedTrip,
  markInviting,
  setEmailInvites,
  setOwnShared,
  setOwnSharedCount,
  setOwnSharedStatus,
  setProfile,
  setRealtimeStatus,
  setTripMembers,
  setTripPresence,
  subscribeCollab,
} from './collabState';
import { type AcceptedInvite, type CollabResult, type InvitePreview, type LinkInvite, MembersApi, type TripInvite, COLLAB_MESSAGES } from './membersApi';
import { TripRealtime, realtimeClientOf } from './realtime';
import { type CloudSync, type SyncMeta, type TripRef, getSyncSession, noticeDetached, storeSyncMeta, syncNow } from './sync';

interface Session {
  store: AppStore;
  sync: CloudSync;
  userId: string;
  members: MembersApi;
  meta: SyncMeta;
  realtime: TripRealtime | null;
}

/** 기기 메타: 내 여행 id → 멤버 수(나 포함, 2 이상만) */
export const ownSharedKey = (userId: string) => `collab:shared:${userId}`;

let session: Session | null = null;

const notSignedIn = <T>(): CollabResult<T> => ({ ok: false, error: COLLAB_MESSAGES.auth, reason: 'auth' });

function refFor(tripId: string): TripRef {
  const entry = getCollab().access[tripId];
  return { ownerId: entry?.ownerId ?? session?.userId ?? '', id: tripId };
}

function origin(): string {
  return typeof location !== 'undefined' ? location.origin : '';
}

/** 같이 편집을 켜요 (sync.ts가 로그인·동기화가 켜질 때 불러요). 돌려주는 함수로 꺼요. */
export function startCollab(input: { store: AppStore; sync: CloudSync; client: unknown; userId: string }): () => void {
  const client = input.client as SupabaseClient;
  const meta = storeSyncMeta(input.store);
  const members = new MembersApi({ client, meta, userId: input.userId, now: getNow });
  const rtClient = realtimeClientOf(client);
  const me = input.userId.toLowerCase();
  const current: Session = { store: input.store, sync: input.sync, userId: input.userId, members, meta, realtime: null };
  if (rtClient) {
    current.realtime = new TripRealtime({
      client: rtClient,
      me,
      onTripChanged: (_localId, ref, payload) => {
        void (async () => {
          if (session !== current) return;
          // 내가 올린 것의 신호면 이미 맞춰져 있어요
          if (payload.updatedBy?.toLowerCase() === me && (await current.sync.remoteRevOf(ref)) === payload.rev) return;
          await syncNow(ref);
        })();
      },
      onMembersChanged: (localId, ref, payload) => {
        if (session !== current) return;
        // 내가 빠졌으면 그 여행을 다시 받아요 → 보이지 않으니 기기 사본으로 남아요
        if (payload.userId === me && payload.change === 'left') void syncNow(ref);
        else void refreshMembers(localId);
      },
      onPull: (_localId, ref) => {
        if (session === current) void syncNow(ref);
      },
      onPresence: (localId, peers) => setTripPresence(localId, peers),
      onStatus: (localId, status) => setRealtimeStatus(localId, status),
    });
  }
  session = current;
  refreshAgain.clear(); // 다른 세션의 대기 표시는 버려요

  let lastEditing = getCollab().editing;
  const reconcile = () => {
    if (session !== current) return;
    const snapshot = getCollab();
    for (const tripId of Object.keys(snapshot.open)) {
      const trip = current.store.getTrip(tripId);
      if (!trip || trip.isSample) continue; // 샘플 여행은 서버에 없어요
      if (!getCollab().members[tripId]) {
        // (nested reconcile가 이미 받기 시작했을 수 있어서 낡은 snapshot이 아니라 지금 값을 봐요)
        const own = !snapshot.access[tripId];
        if (own && !isSharedTrip(snapshot, tripId) && (snapshot.ownSharedStatus === 'ready' || snapshot.ownSharedStatus === 'idle' || snapshot.ownSharedStatus === 'loading')) {
          // 같이 쓰지 않는 내 여행은 멤버를 묻지 않아요 (내 여행 목록을 서버에서 받은 뒤 ready면 그 목록이 맞아요. 받는 중이면 기다려요)
          if (snapshot.ownSharedStatus === 'ready') setTripMembers(tripId, { status: 'ready', list: [] });
        } else void refreshMembers(tripId);
      }
      if (current.realtime && isSharedTrip(snapshot, tripId)) current.realtime.open(tripId, refFor(tripId));
    }
    if (current.realtime) {
      for (const id of current.realtime.openIds()) {
        if (!snapshot.open[id] || !isSharedTrip(snapshot, id) || !current.store.getTrip(id)) current.realtime.close(id);
      }
      if (snapshot.editing !== lastEditing) {
        if (lastEditing && lastEditing.tripId !== snapshot.editing?.tripId) current.realtime.setField(lastEditing.tripId, null);
        if (snapshot.editing) current.realtime.setField(snapshot.editing.tripId, snapshot.editing.field);
        lastEditing = snapshot.editing;
      }
    }
  };
  const unsubscribe = subscribeCollab(reconcile);
  const unsubscribeStore = input.store.subscribe(reconcile); // 여행이 지워지거나 사본으로 바뀌면 채널을 닫아요
  reconcile();
  void (async () => {
    // 기억한 값을 먼저 보여 주고, 서버에서 한 번 다시 받아요
    try {
      const remembered = await meta.get<Record<string, number>>(ownSharedKey(input.userId));
      if (session === current && remembered && getCollab().ownSharedStatus === 'idle') setOwnShared(cleanCounts(remembered));
    } catch {
      /* 기억을 못 읽어도 서버에서 받아요 */
    }
    if (session === current) await refreshOwnShared();
  })();
  return () => {
    unsubscribe();
    unsubscribeStore();
    current.realtime?.closeAll();
    if (session === current) session = null;
    refreshAgain.clear();
  };
}

/** 여행의 멤버 목록을 다시 받아요. 기기에만 있는 여행(사본)은 부르지 않아요. */
export async function refreshMembers(tripId: string): Promise<void> {
  const current = session ?? null;
  if (!current) return;
  const previous = getCollab().members[tripId];
  if (previous?.status === 'loading') {
    refreshAgain.add(tripId); // 받는 중에 바뀌었으면 끝난 뒤 한 번 더
    return;
  }
  setTripMembers(tripId, { status: 'loading', list: previous?.list ?? [] }); // 먼저 표시해서 겹쳐 부르지 않아요
  if ((await current.sync.localOnlyIds()).includes(tripId)) {
    setTripMembers(tripId, { status: 'ready', list: [] });
    return;
  }
  const ref = refFor(tripId);
  const result = await current.members.listMembers(ref.ownerId, ref.id);
  if (session !== current) return;
  const mine = ref.ownerId === current.userId;
  if (result.ok) {
    setTripMembers(tripId, { status: 'ready', list: result.data });
    if (mine) await rememberOwnShared(current, tripId, result.data.length);
  } else if (result.reason === 'no-access' && mine) {
    setTripMembers(tripId, { status: 'ready', list: [] }); // 아직 올리지 않은 내 여행
    await rememberOwnShared(current, tripId, 0);
  } else setTripMembers(tripId, { status: 'error', list: previous?.list ?? [], error: result.error });
  if (refreshAgain.delete(tripId)) void refreshMembers(tripId);
}

const refreshAgain = new Set<string>();

/** 목록 화면이 멤버 목록을 한꺼번에 묻지 않게 동시에 받는 수 */
export const MEMBERS_FETCH_LIMIT = 2;
let membersRunning = 0;
const membersWaiting: string[] = [];

/**
 * refreshMembers를 대기열로 불러요: 동시에 MEMBERS_FETCH_LIMIT개까지만 받고, 나머지는 끝나는 대로 이어서 받아요.
 * 이미 기다리는 여행은 다시 넣지 않아요. 끝나면 돌려주는 약속이 풀려요.
 */
export function refreshMembersQueued(tripId: string): Promise<void> {
  const waiting = queuedMembers.get(tripId);
  if (waiting) return waiting;
  const done = new Promise<void>((resolve) => {
    membersWaiting.push(tripId);
    queuedDone.set(tripId, resolve);
  });
  queuedMembers.set(tripId, done);
  pumpMembers();
  return done;
}

const queuedMembers = new Map<string, Promise<void>>();
const queuedDone = new Map<string, () => void>();

function pumpMembers(): void {
  while (membersRunning < MEMBERS_FETCH_LIMIT && membersWaiting.length > 0) {
    const tripId = membersWaiting.shift() as string;
    const resolve = queuedDone.get(tripId);
    queuedDone.delete(tripId);
    queuedMembers.delete(tripId);
    membersRunning += 1;
    void refreshMembers(tripId)
      .catch(() => undefined)
      .finally(() => {
        membersRunning -= 1;
        resolve?.();
        pumpMembers();
      });
  }
}

function cleanCounts(value: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (typeof value !== 'object' || value === null) return out;
  for (const [id, count] of Object.entries(value as Record<string, unknown>)) {
    if (typeof count === 'number' && Number.isFinite(count) && count > 1 && id.length <= 80) out[id] = Math.floor(count);
  }
  return out;
}

async function saveOwnShared(current: Session): Promise<void> {
  try {
    await current.meta.set(ownSharedKey(current.userId), getCollab().ownShared);
  } catch {
    /* 기억을 못 써도 화면 상태는 맞아요 */
  }
}

async function rememberOwnShared(current: Session, tripId: string, count: number): Promise<void> {
  if (setOwnSharedCount(tripId, count) && session === current) await saveOwnShared(current);
}

/**
 * 내 여행 중 다른 멤버가 있는 것을 서버에서 다시 받아 기억해요 (목록 칩·회원탈퇴 경고 숫자).
 * 실패하면 기억한 값을 그대로 두고 상태만 error예요.
 */
export async function refreshOwnShared(): Promise<void> {
  const current = session;
  if (!current) return;
  setOwnSharedStatus('loading');
  const result = await current.members.listOwnedShared();
  if (session !== current) return;
  if (!result.ok) {
    setOwnSharedStatus('error');
    return;
  }
  setOwnShared(result.data, 'ready');
  await saveOwnShared(current);
}

/** 내 닉네임을 다시 받아요 */
export async function refreshNickname(): Promise<void> {
  const current = session;
  if (!current) return;
  const previous = getCollab().profile;
  setProfile({ status: 'loading', nickname: previous.nickname });
  const result = await current.members.getMyNickname();
  if (session !== current) return;
  setProfile(result.ok ? { status: 'ready', nickname: result.data } : { status: 'error', nickname: previous.nickname, error: result.error });
}

/** 내 닉네임을 저장해요 (1~20자). 저장하면 받아 둔 멤버 목록의 내 이름도 바뀌어요 */
export async function saveNickname(nickname: string): Promise<CollabResult<string>> {
  const current = session;
  if (!current) return notSignedIn();
  const result = await current.members.setMyNickname(nickname);
  if (result.ok && session === current) setProfile({ status: 'ready', nickname: result.data });
  return result;
}

export interface ResolvedClash {
  /** 이 기기 여행을 옮긴 새 id */
  movedTo: string;
  /** 같이 쓰는 여행의 이 기기 id (받았으면 예전 id, 아직 못 받았으면 null) */
  localId: string | null;
}

/**
 * id가 겹쳐 받지 못한 같이 쓰는 여행(cloud status의 clashes, kind 'shared')을 풀어요:
 * 이 기기의 내 여행을 새 id로 옮기고(내용·사진 그대로) 다시 동기화해서 같이 쓰는 여행을 받아요.
 * 내 여행에 다른 멤버가 있으면 옮기지 않아요(옮기면 그 멤버에게서 사라져요) → 'clash-shared'.
 * 자세한 동작은 CloudSync.rehome.
 */
export async function resolveSkippedClash(tripId: string): Promise<CollabResult<ResolvedClash>> {
  const current = session;
  if (!current) return notSignedIn();
  if (getCollab().access[tripId]) return { ok: false, error: COLLAB_MESSAGES['clash-shared'], reason: 'clash-shared' };
  if (!current.store.getTrip(tripId)) return { ok: false, error: COLLAB_MESSAGES['clash-missing'], reason: 'clash-missing' };
  // 내 서버 여행에 멤버가 있는지 확인해요 (서버에 없으면 no-access — 옮겨도 돼요)
  const members = await current.members.listMembers(current.userId, tripId);
  if (session !== current) return notSignedIn();
  if (members.ok && members.data.length > 1) return { ok: false, error: COLLAB_MESSAGES['clash-shared'], reason: 'clash-shared' };
  if (!members.ok && members.reason !== 'no-access') return members;
  const moved = await current.sync.rehome(tripId);
  if (!moved) return { ok: false, error: COLLAB_MESSAGES['clash-missing'], reason: 'clash-missing' };
  // 첫 동기화가 예전 id의 내 서버 여행을 지우고(묘비) 새 id를 올려요. 다음 동기화가 같이 쓰는 여행을 받아요.
  await syncNow(undefined, { fresh: true });
  await syncNow(undefined, { fresh: true });
  const entry = getCollab().access[tripId];
  return { ok: true, data: { movedTo: moved.toId, localId: entry ? tripId : null } };
}

/** 내 여행이 아직 서버에 없으면 먼저 올려요 (초대는 서버에 있는 여행에만 만들 수 있어요) */
async function ensureUploaded(current: Session, tripId: string): Promise<boolean> {
  if ((await current.sync.remoteRevOf({ ownerId: current.userId, id: tripId })) !== undefined) return true;
  await syncNow({ ownerId: current.userId, id: tripId }); // 이 여행만 새로 맞춰요 (돌고 있던 판의 옛 목록을 쓰지 않아요)
  return (await current.sync.remoteRevOf({ ownerId: current.userId, id: tripId })) !== undefined;
}

function ownerOnly<T>(tripId: string): CollabResult<T> | null {
  return getCollab().access[tripId] ? { ok: false, error: COLLAB_MESSAGES.forbidden, reason: 'forbidden' } : null;
}

export type LinkInviteView = LinkInvite & { url: string };

/** 편집 링크를 새로 만들어요 (이전 링크는 꺼져요). 소유자만. */
export async function createLinkInvite(tripId: string): Promise<CollabResult<LinkInviteView>> {
  const current = session;
  if (!current) return notSignedIn();
  const denied = ownerOnly<LinkInviteView>(tripId);
  if (denied) return denied;
  if (!(await ensureUploaded(current, tripId))) return { ok: false, error: COLLAB_MESSAGES.network, reason: 'network' };
  const result = await current.members.createLinkInvite(tripId);
  if (!result.ok) return result;
  markInviting(tripId, true);
  return { ok: true, data: { ...result.data, url: joinUrl(origin(), result.data.token) } };
}

/** 이 기기에서 만든 살아 있는 편집 링크 (다시 복사용). 없으면 null */
export async function getLinkInvite(tripId: string): Promise<CollabResult<LinkInviteView | null>> {
  const current = session;
  if (!current) return notSignedIn();
  const result = await current.members.getLinkInvite(tripId);
  if (!result.ok) return result;
  if (result.data) markInviting(tripId, true);
  return { ok: true, data: result.data ? { ...result.data, url: joinUrl(origin(), result.data.token) } : null };
}

export async function revokeInvite(tripId: string, inviteId: string): Promise<CollabResult<boolean>> {
  const current = session;
  if (!current) return notSignedIn();
  return current.members.revokeInvite(tripId, inviteId);
}

export async function listInvites(tripId: string): Promise<CollabResult<TripInvite[]>> {
  const current = session;
  if (!current) return notSignedIn();
  return current.members.listInvites(tripId);
}

/** 이메일로 초대 (메일 발송 없음). 소유자만. */
export async function inviteByEmail(tripId: string, email: string): Promise<CollabResult<{ inviteId: string }>> {
  const current = session;
  if (!current) return notSignedIn();
  const denied = ownerOnly<{ inviteId: string }>(tripId);
  if (denied) return denied;
  if (!(await ensureUploaded(current, tripId))) return { ok: false, error: COLLAB_MESSAGES.network, reason: 'network' };
  const result = await current.members.inviteByEmail(tripId, email);
  if (result.ok) markInviting(tripId, true);
  return result;
}

export async function previewInvite(token: string): Promise<CollabResult<InvitePreview>> {
  const current = session;
  if (!current) return notSignedIn();
  return current.members.previewInvite(token);
}

export type JoinedTrip = AcceptedInvite & {
  /** 이 기기에서 그 여행의 id. 받지 못했으면(내 여행과 id가 겹침 등) null */
  localId: string | null;
};

/** 받은 뒤 전체를 다시 받아요(막 들어온 여행은 증분으로 안 보일 수 있어요, README §8-4) */
async function afterJoin(result: CollabResult<AcceptedInvite>): Promise<CollabResult<JoinedTrip>> {
  if (!result.ok) return result;
  const { ownerId, tripId } = result.data;
  if (session && ownerId !== session.userId.toLowerCase()) await syncNow({ ownerId, id: tripId }); // 들어온 여행만 새로 받아요
  const mine = session && ownerId === session.userId.toLowerCase();
  const entry = getCollab().access[tripId];
  const localId = mine || (entry && entry.ownerId === ownerId) ? tripId : null;
  return { ok: true, data: { ...result.data, localId } };
}

/** 편집 링크로 참여해요 */
export async function acceptInvite(token: string): Promise<CollabResult<JoinedTrip>> {
  const current = session;
  if (!current) return notSignedIn();
  return afterJoin(await current.members.acceptInvite(token));
}

/** 내 이메일로 온 초대를 다시 받아요 */
export async function refreshEmailInvites(): Promise<void> {
  const current = session;
  if (!current) return;
  const previous = getCollab().emailInvites;
  setEmailInvites({ status: 'loading', list: previous.list });
  const result = await current.members.listMyEmailInvites();
  if (session !== current) return;
  setEmailInvites(result.ok ? { status: 'ready', list: result.data } : { status: 'error', list: previous.list, error: result.error });
}

export async function acceptEmailInvite(inviteId: string): Promise<CollabResult<JoinedTrip>> {
  const current = session;
  if (!current) return notSignedIn();
  const result = await afterJoin(await current.members.acceptEmailInvite(inviteId));
  void refreshEmailInvites();
  return result;
}

export async function declineEmailInvite(inviteId: string): Promise<CollabResult<boolean>> {
  const current = session;
  if (!current) return notSignedIn();
  const result = await current.members.declineEmailInvite(inviteId);
  void refreshEmailInvites();
  return result;
}

/** 소유자만: 멤버를 빼요 */
export async function removeMember(tripId: string, userId: string): Promise<CollabResult<boolean>> {
  const current = session;
  if (!current) return notSignedIn();
  const denied = ownerOnly<boolean>(tripId);
  if (denied) return denied;
  const result = await current.members.removeMember(tripId, userId);
  void refreshMembers(tripId);
  return result;
}

/**
 * 같이 쓰는 여행에서 나가요(편집자). 서버에서 나간 뒤 이 기기에는 새 id의 내 사본을 남겨요(자동으로 올리지 않아요).
 * data는 사본 id예요.
 */
export async function leaveTrip(tripId: string): Promise<CollabResult<{ copyId: string | null }>> {
  const current = session;
  if (!current) return notSignedIn();
  const entry = getCollab().access[tripId];
  if (!entry) return { ok: false, error: COLLAB_MESSAGES.forbidden, reason: 'forbidden' };
  current.sync.beginLeave(tripId); // 실시간 신호로 판이 먼저 알아채도 "나왔어요" 하나만 남게
  const result = await current.members.leave(entry.ownerId, tripId);
  if (!result.ok && result.reason !== 'no-access') {
    current.sync.endLeave(tripId);
    return result;
  }
  const detached = await current.sync.detach(tripId, 'left');
  if (detached) noticeDetached([detached]);
  await syncNow();
  return { ok: true, data: { copyId: detached?.toId ?? null } };
}

/** 같이 쓰기가 끝나 남긴 사본을 내 계정에 올려요 (사용자가 고를 때만) */
export async function uploadLocalCopy(tripId: string): Promise<void> {
  const current = session ?? getSyncSessionAsCollab();
  if (!current) return;
  await current.sync.allowUpload(tripId);
  await syncNow();
}

function getSyncSessionAsCollab(): Pick<Session, 'sync'> | null {
  const active = getSyncSession();
  return active ? { sync: active.sync } : null;
}
