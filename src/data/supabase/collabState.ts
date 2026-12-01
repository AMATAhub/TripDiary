/**
 * 같이 편집 상태 저장소 (SDK·네트워크 없이 상태만).
 * 화면 훅(@/data/hooks)이 이것만 읽어서, 같이 편집을 쓰지 않는 화면에는 SDK·실시간 코드를 끌어오지 않아요.
 * 값은 동기화(sync.ts)·멤버 API(collab.ts)·실시간(realtime.ts)이 채워요. 클라우드가 없는 빌드에서는 늘 빈 상태예요.
 */
import type { PresenceColor } from '@/domain/collab';
import type { TripRole } from '@/domain/types';

export type LoadStatus = 'idle' | 'loading' | 'ready' | 'error';
/** 실시간 연결: off(같이 쓰는 여행이 아님·로그아웃) · connecting · live · offline(끊김 → 20초마다 받기) */
export type RealtimeStatus = 'off' | 'connecting' | 'live' | 'offline';

/** 기기 여행 id → 같이 쓰는 여행(남의 여행)의 주인·내 역할 */
export type CollabAccessMap = Record<string, { ownerId: string; role: TripRole }>;

export interface CollabMember {
  userId: string;
  /** 닉네임 (멤버에게는 닉네임만 보여요. 비어 있으면 '멤버') */
  nickname: string;
  role: TripRole;
  joinedAt?: string;
  isMe: boolean;
  /** 표시 색 토큰 (presenceColor) */
  color: PresenceColor;
}

export interface PresencePeer {
  userId: string;
  /** 편집 중인 칸 경로 (null이면 보기만) */
  field: string | null;
  at: string;
}

export interface EmailInvite {
  inviteId: string;
  ownerId: string;
  tripId: string;
  tripTitle: string;
  ownerName: string;
  role: TripRole;
  createdAt: string;
}

/** 같이 쓰던 여행이 기기 사본으로 바뀐 일 */
export interface CollabNotice {
  id: string;
  kind: 'detached';
  /** 기기에 남긴 사본 id (화면이 그 여행으로 이동할 때 써요) */
  tripId: string;
  /** 같이 쓰던 여행 id (이제 기기에 없어요 — 열려 있던 화면을 옮길 때 써요) */
  fromId: string;
  /** 같이 쓰던 여행의 이름 */
  name: string;
  /** 사본의 이름 "<이름> (내 사본)" */
  copyName: string;
  reason: 'removed' | 'deleted' | 'left';
  /** 제목 (docs/design/collab.md 9-1) */
  title: string;
  /** 본문 */
  message: string;
}

/** 내 닉네임 (profiles.display_name). nickname은 불러오기 전이면 null, 비어 있으면 '' */
export interface ProfileEntry {
  status: LoadStatus;
  nickname: string | null;
  error?: string;
}

export interface MembersEntry {
  status: LoadStatus;
  list: CollabMember[];
  error?: string;
}

export interface CollabSnapshot {
  /** 로그인한 계정 id (동기화가 켜졌을 때만) */
  me: string | null;
  access: CollabAccessMap;
  members: Record<string, MembersEntry>;
  /** 내 여행 중 초대를 만든 것 (멤버가 들어오는 것을 바로 보려고 채널을 열어요) */
  inviting: Record<string, true>;
  presence: Record<string, PresencePeer[]>;
  realtime: Record<string, RealtimeStatus>;
  emailInvites: { status: LoadStatus; list: EmailInvite[]; error?: string };
  notices: CollabNotice[];
  /** 내가 편집 중인 칸 */
  editing: { tripId: string; field: string | null } | null;
  /** 지금 화면에 열린 여행 (여러 화면이 같은 여행을 열 수 있어 수를 세요) */
  open: Record<string, number>;
  /**
   * 내 여행 중 다른 멤버가 있는 것: 여행 id → 멤버 수(나 포함, 2 이상).
   * 기기 메타에 기억해서 목록·홈·캘린더 칩을 네트워크 없이 그려요. 멤버 목록을 받을 때·로그인할 때 고쳐요.
   */
  ownShared: Record<string, number>;
  /** ownShared를 서버에서 다시 받은 상태 (ready면 서버 기준으로 맞아요) */
  ownSharedStatus: LoadStatus;
  profile: ProfileEntry;
}

const EMPTY: CollabSnapshot = {
  me: null,
  access: {},
  members: {},
  inviting: {},
  presence: {},
  realtime: {},
  emailInvites: { status: 'idle', list: [] },
  notices: [],
  editing: null,
  open: {},
  ownShared: {},
  ownSharedStatus: 'idle',
  profile: { status: 'idle', nickname: null },
};

let state: CollabSnapshot = EMPTY;
const listeners = new Set<() => void>();

function update(patch: Partial<CollabSnapshot>): void {
  state = { ...state, ...patch };
  listeners.forEach((listener) => listener());
}

export function getCollab(): CollabSnapshot {
  return state;
}

export function subscribeCollab(listener: () => void): () => void {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/** 로그아웃·동기화 끔: 계정에 묶인 것은 비우고, 화면이 연 여행과 알림은 남겨요 */
export function resetCollab(me: string | null = null): void {
  update({ ...EMPTY, me, open: state.open, notices: state.notices, editing: state.editing });
}

/** 로그인한 계정을 알려요. 같이 편집 세션(collab.ts)이 만들어진 뒤에 불러서, me를 보고 도는 화면 effect가 세션을 바로 써요. */
export function setCollabMe(me: string | null): void {
  if (state.me !== me) update({ me });
}

/** 기기 메타: 이 기기에서 만든 편집 링크 (계정별). 로그아웃·계정 전환 때 지워요. */
export const linksKey = (userId: string) => `collab:links:${userId}`;

export function setCollabAccess(access: CollabAccessMap): void {
  update({ access });
}

export function setTripMembers(tripId: string, entry: MembersEntry): void {
  update({ members: { ...state.members, [tripId]: entry } });
}

export function markInviting(tripId: string, on: boolean): void {
  if (Boolean(state.inviting[tripId]) === on) return;
  const inviting = { ...state.inviting };
  if (on) inviting[tripId] = true;
  else delete inviting[tripId];
  update({ inviting });
}

export function setTripPresence(tripId: string, peers: PresencePeer[]): void {
  update({ presence: { ...state.presence, [tripId]: peers } });
}

export function setRealtimeStatus(tripId: string, status: RealtimeStatus): void {
  if (state.realtime[tripId] === status) return;
  update({ realtime: { ...state.realtime, [tripId]: status } });
}

export function setEmailInvites(next: CollabSnapshot['emailInvites']): void {
  update({ emailInvites: next });
}

export function pushCollabNotices(notices: CollabNotice[]): void {
  if (notices.length === 0) return;
  const known = new Set(state.notices.map((notice) => notice.id));
  update({ notices: [...state.notices, ...notices.filter((notice) => !known.has(notice.id))] });
}

export function dismissCollabNotice(id: string): void {
  update({ notices: state.notices.filter((notice) => notice.id !== id) });
}

/** 내가 편집 중인 칸을 알려요 (null이면 보기만). 실시간이 presence로 멤버에게 보내요. */
export function setEditingField(tripId: string, field: string | null): void {
  const current = state.editing;
  if (current?.tripId === tripId && current.field === field) return;
  if (field === null && current?.tripId !== tripId) return; // 표시가 없거나 다른 여행의 표시면 건드리지 않아요
  update({ editing: { tripId, field } });
}

/** 화면이 여행을 열었어요. 돌려주는 함수로 닫아요. */
export function openCollabTrip(tripId: string): () => void {
  update({ open: { ...state.open, [tripId]: (state.open[tripId] ?? 0) + 1 } });
  let closed = false;
  return () => {
    if (closed) return;
    closed = true;
    const count = (state.open[tripId] ?? 1) - 1;
    const open = { ...state.open };
    if (count > 0) open[tripId] = count;
    else delete open[tripId];
    const editing = count > 0 || state.editing?.tripId !== tripId ? state.editing : null;
    update({ open, editing });
  };
}

/** 내 여행의 멤버 수 기억을 바꿔요 (2 미만이면 지워요). 바뀌었으면 true */
export function setOwnSharedCount(tripId: string, count: number): boolean {
  const before = state.ownShared[tripId] ?? 0;
  const after = count > 1 ? count : 0;
  if (before === after) return false;
  const ownShared = { ...state.ownShared };
  if (after > 1) ownShared[tripId] = after;
  else delete ownShared[tripId];
  update({ ownShared });
  return true;
}

export function setOwnShared(ownShared: Record<string, number>, status?: LoadStatus): void {
  update({ ownShared, ...(status ? { ownSharedStatus: status } : {}) });
}

export function setOwnSharedStatus(status: LoadStatus): void {
  if (state.ownSharedStatus !== status) update({ ownSharedStatus: status });
}

/** 내 닉네임 상태. 닉네임이 바뀌면 받아 둔 멤버 목록의 내 줄도 바꿔요 */
export function setProfile(profile: ProfileEntry): void {
  const nickname = profile.nickname;
  if (nickname === null || nickname === state.profile.nickname) {
    update({ profile });
    return;
  }
  const shown = nickname || '멤버';
  const members: Record<string, MembersEntry> = {};
  for (const [tripId, entry] of Object.entries(state.members)) {
    members[tripId] = entry.list.some((member) => member.isMe && member.nickname !== shown)
      ? { ...entry, list: entry.list.map((member) => (member.isMe ? { ...member, nickname: shown } : member)) }
      : entry;
  }
  update({ profile, members });
}

/** 같이 쓰는 여행인지: 남의 여행이거나, 내 여행에 다른 멤버가 있거나(받은 목록·기억), 초대를 만들었어요 */
export function isSharedTrip(snapshot: CollabSnapshot, tripId: string): boolean {
  if (snapshot.access[tripId]) return true;
  if (snapshot.inviting[tripId]) return true;
  const members = snapshot.members[tripId];
  // 이번에 받은 멤버 목록이 있으면 그것이 맞아요. 없으면 기기에 기억한 값으로 판단해요
  if (members && members.status === 'ready') return members.list.length > 1;
  return (members?.list.length ?? 0) > 1 || (snapshot.ownShared[tripId] ?? 0) > 1;
}
