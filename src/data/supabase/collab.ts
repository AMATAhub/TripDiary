/**
 * 같이 편집 연결부: 멤버·초대 API(membersApi)와 실시간(realtime)을 동기화(sync.ts)와 화면 상태(collabState)에 이어요.
 * 화면은 @/data/hooks의 훅(useTripMembers·useTripPresence·useCollabActions …)으로만 써요. 이 파일은 그 훅이 필요할 때 불러와요.
 *
 * - 열린 여행마다 멤버 목록을 한 번 받아(내 여행이면 같이 쓰는지 알려고) 같이 쓰는 여행이면 실시간 채널을 열어요.
 * - 내가 편집 중인 칸(collabState.editing)을 presence로 보내요.
 * - 서버 신호를 받으면 그 여행만 다시 받아요. 내가 쓴 것의 메아리(updated_by = 나, rev = 마지막으로 맞춘 값)는 건너뛰어요.
 */
import type { SupabaseClient } from '@supabase/supabase-js';
import { joinUrl } from '@/domain/collab';
import { getNow } from '@/platform/clock';
import type { AppStore } from '../store';
import { getCollab, isSharedTrip, markInviting, setEmailInvites, setRealtimeStatus, setTripMembers, setTripPresence, subscribeCollab } from './collabState';
import { type AcceptedInvite, type CollabResult, type InvitePreview, type LinkInvite, MembersApi, type TripInvite, COLLAB_MESSAGES } from './membersApi';
import { TripRealtime, realtimeClientOf } from './realtime';
import { type CloudSync, type TripRef, getSyncSession, noticeDetached, storeSyncMeta, syncNow } from './sync';

interface Session {
  store: AppStore;
  sync: CloudSync;
  userId: string;
  members: MembersApi;
  realtime: TripRealtime | null;
}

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
  const members = new MembersApi({ client, meta: storeSyncMeta(input.store), userId: input.userId, now: getNow });
  const rtClient = realtimeClientOf(client);
  const me = input.userId.toLowerCase();
  const current: Session = { store: input.store, sync: input.sync, userId: input.userId, members, realtime: null };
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

  let lastEditing = getCollab().editing;
  const reconcile = () => {
    if (session !== current) return;
    const snapshot = getCollab();
    for (const tripId of Object.keys(snapshot.open)) {
      const trip = current.store.getTrip(tripId);
      if (!trip || trip.isSample) continue; // 샘플 여행은 서버에 없어요
      if (!snapshot.members[tripId]) void refreshMembers(tripId);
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
  return () => {
    unsubscribe();
    unsubscribeStore();
    current.realtime?.closeAll();
    if (session === current) session = null;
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
  if (result.ok) setTripMembers(tripId, { status: 'ready', list: result.data });
  else if (result.reason === 'no-access' && ref.ownerId === current.userId) setTripMembers(tripId, { status: 'ready', list: [] }); // 아직 올리지 않은 내 여행
  else setTripMembers(tripId, { status: 'error', list: previous?.list ?? [], error: result.error });
  if (refreshAgain.delete(tripId)) void refreshMembers(tripId);
}

const refreshAgain = new Set<string>();

/** 내 여행이 아직 서버에 없으면 먼저 올려요 (초대는 서버에 있는 여행에만 만들 수 있어요) */
async function ensureUploaded(current: Session, tripId: string): Promise<boolean> {
  if ((await current.sync.remoteRevOf({ ownerId: current.userId, id: tripId })) !== undefined) return true;
  await syncNow();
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
  if (session && ownerId !== session.userId.toLowerCase()) await syncNow();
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
  const result = await current.members.leave(entry.ownerId, tripId);
  if (!result.ok && result.reason !== 'no-access') return result;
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
