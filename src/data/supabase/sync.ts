/**
 * 클라우드 동기화 (CloudSync).
 *
 * 내 기기가 먼저: 기기(IndexedDB) 기록이 원본이고, 클라우드는 로그인했을 때 쓰는 사본이에요.
 * 로그인하면 저절로 동기화해요(받기·올리기). 이 기기에서 설정으로 끈 경우(`preferences.cloudSyncOff`)만 쉬어요.
 * 오프라인·비로그인에서도 기기 기록은 그대로 동작해요.
 *
 * 여행 단위 규칙 (base = 마지막으로 양쪽이 일치했던 상태, 계정별로 기기에 기록):
 *   - 기기만 바뀜(rev/updatedAt이 base와 다름)  → 올려요(push)
 *   - 서버만 바뀜(서버 rev가 base와 다름)        → 받아요(pull)
 *   - 둘 다 바뀜                                → mergeTrips로 항목 단위로 합치고, base와 비교해
 *                                                 "같은 항목이 양쪽에서 다르게 바뀐 것"만 충돌로 알려요.
 *                                                 (충돌은 더 나중에 고친 쪽으로 먼저 맞춰 두고, 사용자가 고를 수 있어요)
 *   - 한쪽은 삭제, 다른 쪽은 수정               → 수정한 쪽을 남기고 충돌로 알려요 (기록을 조용히 잃지 않아요)
 *   - 서버에 행이 아예 없음(묘비도 없음)         → 삭제로 보지 않아요. 기기 기록을 다시 올려요
 *                                                 (빈 서버로 기기 기록을 덮어쓰지 않아요)
 *   - 서버 payload가 검증에 실패                → 그 여행은 건드리지 않아요
 *   - 샘플 여행(isSample)                       → 동기화하지 않아요 (이 기기 체험용)
 *
 * 계정 전환 (선택한 동작):
 *   기기 기록은 이 기기에서 처음 동기화한 계정에 "연결"돼요(meta `cloud:device-owner`).
 *   다른 계정으로 로그인하면 동기화를 멈추고(issue = 'account-switch') 사용자에게 물어요.
 *     - resolveAccountSwitch('merge')       : 이 기기의 기록을 새 계정에도 올리고, 새 계정 기록을 받아 합쳐요.
 *                                             이전 계정이 멤버로 참여한 여행은 빼 둬요(cloud:held:<계정>, 기기에는 그대로).
 *     - resolveAccountSwitch('local-only')  : 클라우드 동기화를 끄고 아무것도 옮기지 않아요.
 *   어느 경우에도 이전 계정의 기기 기록을 지우지 않고, 묻지 않고 새 계정에 올리지도 않아요.
 *   로그아웃해도 기기 기록은 그대로 남아요(지우려면 설정의 "빈 여행장으로 시작").
 */
import { useSyncExternalStore } from 'react';
import { detachedCopyName } from '@/domain/collab';
import { keepSchedulePlaces, mergeTrips, pickDecor, topWithoutCollections } from '@/domain/merge';
import type { MergeConflict, TripScalarFields } from '@/domain/merge';
import { type TombstoneKind, applyTombstones, isBuried, isEmptyTombstones, mergeTombstones } from '@/domain/tombstones';
import { type DayNote, type Expense, type PackingItem, type Place, type Preferences, type ScheduleItem, type Tombstones, type Trip, type TripRole, type Visit, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import type { AppStore } from '../store';
import { type AuthState, getAuthState, initAuth, subscribeAuth } from './auth';
import { type CollabNotice, getCollab, isSharedTrip, linksKey, pushCollabNotices, resetCollab, setCollabAccess, setCollabMe, subscribeCollab } from './collabState';
import { isCloudConfigured } from './config';
import { COLLAB_ERRORS, errorCode } from './collabErrors';
import type { PushInput, RemoteTripRecord, RemoteTrips } from './remoteTrips';

// ═════════════════════════════ 순수 규칙 ═════════════════════════════

export interface BaseEntry {
  /** 마지막으로 일치했던 서버 rev */
  remoteRev: number;
  /** 마지막으로 일치했던 여행 (서버가 묘비였으면 null) */
  trip: Trip | null;
  /** 같이 쓰는 여행(남의 여행)이면 주인과 서버 id. 내 여행은 비워 둬요(옛 기록과 같은 모양) */
  ownerId?: string;
  id?: string;
}
export type BaseMap = Record<string, BaseEntry>;

export type SyncConflictKind = MergeConflict['kind'] | 'deleted';

export interface SyncConflict {
  /** 화면에서 고를 때 쓰는 고유 키 */
  key: string;
  tripId: string;
  tripName: string;
  kind: SyncConflictKind;
  /** 항목 id (note는 날짜, trip·deleted는 여행 id, expense·packing은 항목 id) */
  id: string;
  /** 이 기기의 값 (삭제됐으면 null). kind=trip이면 목록(경비·준비물 포함)을 뺀 여행 필드 */
  local: unknown;
  /** 서버(다른 기기)의 값 (삭제됐으면 null) */
  remote: unknown;
  /** 자동으로 먼저 적용해 둔 쪽 */
  chosen: 'local' | 'remote';
  /**
   * 서버 쪽 값을 마지막으로 고친 사람(user id, 소문자) — 화면의 "{닉네임}의 값".
   * 항목은 그 항목의 updatedBy, 여행 삭제(deleted)는 서버 행의 updated_by예요.
   * 여행 정보(kind=trip)와 서버 쪽에서 지운 항목은 누가 했는지 정확히 몰라 비워 둬요(화면은 "멤버의 값").
   * 내 id면 내 다른 기기예요.
   */
  remoteBy?: string;
}

export type Decision =
  | { action: 'none' }
  | { action: 'forget' }
  | { action: 'push'; trip: Trip; expectedRev: number | null; conflicts: SyncConflict[] }
  | { action: 'push-delete'; expectedRev: number | null }
  | { action: 'pull'; record: RemoteTripRecord; conflicts: SyncConflict[] }
  | { action: 'pull-delete'; record: RemoteTripRecord }
  | { action: 'merge'; trip: Trip; expectedRev: number; conflicts: SyncConflict[] };

export function stamp(trip: Trip | null | undefined): string {
  return trip ? `${trip.rev}|${trip.updatedAt}` : '∅';
}

/** 키 순서와 undefined에 흔들리지 않는 비교 (서버 JSONB는 키 순서를 바꿔요) */
export function stableStringify(value: unknown): string {
  if (value === undefined) return 'undefined';
  if (value === null || typeof value !== 'object') return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map((item) => (item === undefined ? 'null' : stableStringify(item))).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, item]) => item !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([key, item]) => `${JSON.stringify(key)}:${stableStringify(item)}`).join(',')}}`;
}

function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (a === undefined || b === undefined || a === null || b === null) return false;
  return stableStringify(a) === stableStringify(b);
}

type TopFields = TripScalarFields;

/** 목록(경비·준비물 포함)·삭제 표식·rev·updatedAt을 뺀 여행 필드 */
const topOf = topWithoutCollections;

/** 항목·행의 updatedBy (없거나 이상하면 undefined) */
function actorOf(value: unknown): string | undefined {
  const by = typeof value === 'object' && value !== null ? (value as { updatedBy?: unknown }).updatedBy : undefined;
  return typeof by === 'string' && by.length > 0 && by.length <= 80 ? by.toLowerCase() : undefined;
}

function conflictKey(tripId: string, kind: SyncConflictKind, id: string): string {
  return `${tripId}:${kind}:${id}`;
}

/**
 * 한 목록을 base와 비교해 3방향으로 합쳐요. 기본 선택(더 나중에 고친 쪽)은 mergeTrips 결과를 따라요.
 */
function threeWay<T extends { updatedAt?: string }>(
  trip: { id: string; name: string },
  kind: MergeConflict['kind'],
  keyOf: (item: T) => string,
  base: readonly T[] | undefined,
  local: readonly T[],
  remote: readonly T[],
  mergedDefault: readonly T[],
  conflicts: SyncConflict[],
  /** 양쪽 삭제 표식을 합친 것 (이 종류) */
  marks: Tombstones[TombstoneKind] = {},
): T[] {
  const index = (items: readonly T[] | undefined) => new Map((items ?? []).map((item) => [keyOf(item), item] as const));
  const B = index(base);
  const L = index(local);
  const R = index(remote);
  const M = index(mergedDefault);
  const keys = [...new Set([...M.keys(), ...L.keys(), ...R.keys()])];
  const out: T[] = [];
  for (const key of keys) {
    const l = L.get(key);
    const r = R.get(key);
    const b = B.get(key);
    const changedL = !same(l, b);
    const changedR = !same(r, b);
    let pick: T | undefined;
    if (!changedL) pick = r;
    else if (!changedR) pick = l;
    else if (same(l, r)) pick = l;
    else {
      // 같은 항목이 양쪽에서 다르게 바뀌었어요 → 진짜 충돌.
      // 둘 다 있으면 mergeTrips의 선택(더 나중에 고친 쪽).
      // 한쪽이 지웠으면 삭제 표식과 비교해요: 지운 뒤 고쳤으면 고친 쪽, 고친 뒤 지웠으면 지운 쪽.
      // (표식이 없는 옛 기록은 고친 쪽을 남겨요 — 기록을 조용히 잃지 않아요.) 어느 쪽이든 충돌로 알려 고를 수 있어요.
      const existing = l ?? r;
      pick = l && r ? (M.get(key) ?? ((l.updatedAt ?? '') >= (r.updatedAt ?? '') ? l : r)) : existing && isBuried(existing, marks[key]) ? undefined : existing;
      const remoteBy = actorOf(r);
      conflicts.push({
        key: conflictKey(trip.id, kind, key),
        tripId: trip.id,
        tripName: trip.name,
        kind,
        id: key,
        local: l ?? null,
        remote: r ?? null,
        chosen: pick === l ? 'local' : 'remote',
        ...(remoteBy ? { remoteBy } : {}),
      });
    }
    if (pick) out.push(pick);
  }
  return out;
}

/**
 * 양쪽에서 바뀐 여행을 합쳐요. mergeTrips(항목 단위, 더 나중 것 우선)를 먼저 돌리고,
 * base로 "한쪽만 바꾼 항목"과 "한쪽이 지운 항목"을 바로잡은 뒤, 진짜 충돌만 돌려줘요.
 */
export function mergeWithBase(base: Trip | null | undefined, local: Trip, remote: Trip): { trip: Trip; conflicts: SyncConflict[] } {
  const draft = mergeTrips(local, remote).trip;
  const conflicts: SyncConflict[] = [];
  const meta = { id: local.id, name: local.name };

  // 여행 필드(이름·날짜·여행지 …)
  const baseTop = base ? topOf(base) : undefined;
  const localTop = topOf(local);
  const remoteTop = topOf(remote);
  let top: TopFields;
  const topChangedL = !same(localTop, baseTop);
  const topChangedR = !same(remoteTop, baseTop);
  if (!topChangedL) top = remoteTop;
  else if (!topChangedR || same(localTop, remoteTop)) top = localTop;
  else {
    const localNewer = local.updatedAt >= remote.updatedAt;
    top = localNewer ? localTop : remoteTop;
    conflicts.push({ key: conflictKey(local.id, 'trip', local.id), tripId: local.id, tripName: local.name, kind: 'trip', id: local.id, local: localTop, remote: remoteTop, chosen: localNewer ? 'local' : 'remote' });
  }

  const marks = mergeTombstones(local.deleted, remote.deleted);
  const places = threeWay<Place>(meta, 'place', (item) => item.id, base?.places, local.places, remote.places, draft.places, conflicts, marks.places);
  const schedule = threeWay<ScheduleItem>(meta, 'schedule', (item) => item.id, base?.schedule, local.schedule, remote.schedule, draft.schedule, conflicts, marks.schedule);
  const visits = threeWay<Visit>(meta, 'visit', (item) => item.id, base?.visits, local.visits, remote.visits, draft.visits, conflicts, marks.visits);
  const notes = threeWay<DayNote>(meta, 'note', (item) => item.date, base?.notes, local.notes, remote.notes, draft.notes, conflicts, marks.notes);
  // 경비·준비물도 항목 단위로 (같이 편집: 두 멤버가 동시에 더하거나 고쳐도 둘 다 남아요)
  const expenses = threeWay<Expense>(meta, 'expense', (item) => item.id, base?.expenses, local.expenses ?? [], remote.expenses ?? [], draft.expenses ?? [], conflicts, marks.expenses);
  const packing = threeWay<PackingItem>(meta, 'packing', (item) => item.id, base?.packing, local.packing ?? [], remote.packing ?? [], draft.packing ?? [], conflicts, marks.packing);

  // base가 없거나 낡았어도(처음 맞추는 계정·오래 꺼져 있던 기기) 표식보다 예전 항목은 되살리지 않아요.
  const applied = applyTombstones({ places, schedule, visits, notes, expenses, packing }, marks);
  // 일정이 가리키는 장소가 한쪽에서 지워졌으면 장소를 되살려요 (일정을 조용히 버리지 않아요).
  // 단, 표식이 있으면 그 일정이 장소를 지운 뒤에 고쳐졌을 때만이에요.
  const kept = keepSchedulePlaces(applied.lists.places, applied.lists.schedule, [local.places, remote.places], applied.tombstones);

  const decor = pickDecor(local.decor, remote.decor);

  const trip: Trip = {
    ...top,
    places: kept.places,
    schedule: kept.schedule,
    visits: applied.lists.visits,
    notes: applied.lists.notes,
    // 어느 쪽에도 목록이 없으면 없는 채로 둬요 (옛 여행 모양 유지)
    ...(local.expenses !== undefined || remote.expenses !== undefined ? { expenses: applied.lists.expenses } : {}),
    ...(local.packing !== undefined || remote.packing !== undefined ? { packing: applied.lists.packing } : {}),
    ...(decor ? { decor } : {}),
    ...(isEmptyTombstones(kept.tombstones) ? {} : { deleted: kept.tombstones }),
    rev: Math.max(local.rev, remote.rev) + 1,
    updatedAt: local.updatedAt >= remote.updatedAt ? local.updatedAt : remote.updatedAt,
  } as Trip;
  return { trip, conflicts };
}

function deletedConflict(trip: Trip, localDeleted: boolean, remoteBy?: string): SyncConflict {
  return {
    key: conflictKey(trip.id, 'deleted', trip.id),
    tripId: trip.id,
    tripName: trip.name,
    kind: 'deleted',
    id: trip.id,
    local: localDeleted ? null : trip,
    remote: localDeleted ? trip : null,
    // 삭제와 수정이 부딪치면 항상 기록이 남는 쪽(수정)을 먼저 적용해요
    chosen: localDeleted ? 'remote' : 'local',
    ...(remoteBy ? { remoteBy } : {}),
  };
}

/**
 * 여행 하나에 대해 무엇을 할지 정해요 (순수 함수).
 * @param base   마지막으로 일치했던 상태 (없으면 이 계정으로 처음 맞추는 여행)
 * @param local  이 기기의 여행 (없으면 기기에서 지워졌거나 아직 받지 않음)
 * @param remote 서버 행 (없으면 서버에 행 자체가 없음 — 삭제로 보지 않아요)
 */
export function reconcileTrip(base: BaseEntry | undefined, local: Trip | undefined, remote: RemoteTripRecord | undefined): Decision {
  if (remote?.invalid) return { action: 'none' }; // 읽을 수 없는 서버 기록은 건드리지 않아요
  if (local?.isSample || remote?.trip?.isSample) return { action: 'none' };

  const baseTrip = base?.trip ?? null;
  const localChanged = local ? !baseTrip || stamp(local) !== stamp(baseTrip) : baseTrip !== null;
  const remoteExists = remote !== undefined;
  const remoteChanged = remoteExists && remote.rev !== base?.remoteRev;
  const remoteRev = remote?.rev ?? null;

  // 서버에 행이 없어요 → 기기에 있으면 다시 올리고, 없으면 잊어요.
  if (!remoteExists) {
    if (local) return { action: 'push', trip: local, expectedRev: null, conflicts: [] };
    return base ? { action: 'forget' } : { action: 'none' };
  }

  // 이 기기가 꾸미기를 모르는 옛 버전일 때 받아 둔 여행에는 decor가 빠져 있어요(서버 번호는 같아요) → 새 버전이 된 뒤 채워 넣어요
  const missedDecor = local && !local.decor ? remote.trip?.decor : undefined;

  if (!localChanged && !remoteChanged) return missedDecor ? { action: 'pull', record: remote, conflicts: [] } : { action: 'none' };

  if (localChanged && !remoteChanged) {
    if (local) return { action: 'push', trip: missedDecor ? { ...local, decor: missedDecor } : local, expectedRev: remoteRev, conflicts: [] };
    return remote.deleted ? { action: 'forget' } : { action: 'push-delete', expectedRev: remoteRev };
  }

  if (!localChanged && remoteChanged) {
    if (remote.deleted) return local ? { action: 'pull-delete', record: remote } : { action: 'forget' };
    // 다이어리 꾸미기를 모르는 옛 버전이 고친 여행은 decor가 빠진 채 올라와요 → 받으면서 이 기기의 꾸미기를 되돌려 놓아요
    if (local?.decor && remote.trip && !remote.trip.decor && remote.role !== 'viewer') {
      return { action: 'merge', trip: { ...remote.trip, decor: local.decor, rev: Math.max(local.rev, remote.trip.rev) + 1 }, expectedRev: remote.rev, conflicts: [] };
    }
    return { action: 'pull', record: remote, conflicts: [] };
  }

  // 둘 다 바뀌었어요
  if (!local && remote.deleted) return { action: 'forget' };
  const remoteBy = actorOf(remote);
  if (!local && remote.trip) return { action: 'pull', record: remote, conflicts: [deletedConflict(remote.trip, true, remoteBy)] };
  if (local && remote.deleted) return { action: 'push', trip: local, expectedRev: remote.rev, conflicts: [deletedConflict(local, false, remoteBy)] };
  if (local && remote.trip) {
    const merged = mergeWithBase(baseTrip, local, remote.trip);
    return { action: 'merge', trip: merged.trip, expectedRev: remote.rev, conflicts: merged.conflicts };
  }
  return { action: 'none' };
}

// ═════════════════════════════ 포트 ═════════════════════════════

/** CloudSync가 기기 기록에 닿는 통로. 실제 앱은 AppStore로, 테스트는 메모리로 만들어요. */
export interface LocalTrips {
  list(): Trip[];
  /** 받은·합친 여행을 그대로(rev·updatedAt 유지) 기기에 써요 */
  apply(trips: Trip[]): Promise<void>;
  remove(id: string): Promise<void>;
  /** 사용자의 선택으로 고치는 것 (rev가 올라가서 다음 동기화 때 올라가요) */
  update(id: string, updater: (trip: Trip) => Trip): void;
  /** 지워진 여행을 되살려요 (충돌에서 "삭제 취소"를 고를 때) */
  restore(trip: Trip): void;
  /**
   * 여행을 새 id의 사본으로 옮겨요 (같이 편집이 끝났을 때). 사진도 사본으로 옮겨요.
   * 없으면 apply + remove로 대신해요.
   */
  replaceId?(fromId: string, copy: Trip): Promise<void>;
}

export interface SyncMeta {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

/** 같이 쓰는 여행이 이 기기 사본으로 바뀐 일 (화면 안내용) */
export interface DetachedTrip {
  /** 같이 쓰던 여행의 id (이제 기기에 없어요) */
  fromId: string;
  /** 기기에 남긴 내 사본의 id */
  toId: string;
  /** 같이 쓰던 여행의 이름 */
  name: string;
  /** 사본의 이름: "<이름> (내 사본)" (detachedCopyName) */
  copyName: string;
  ownerId: string;
  /** removed: 빠졌거나 소유자가 탈퇴 · deleted: 소유자가 여행을 지움 · left: 내가 나감 */
  reason: 'removed' | 'deleted' | 'left';
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  merged: number;
  deleted: number;
  conflicts: SyncConflict[];
  skippedInvalid: number;
  /** 같이 쓰던 여행 → 기기 사본 */
  detached: DetachedTrip[];
  /** 기기에서 지워서 나간 같이 쓰는 여행 수 */
  left: number;
  /** 내 여행과 id가 겹쳐 받지 못한 같이 쓰는 여행 수 (= clashes 중 kind 'shared'의 수) */
  skippedClash: number;
  /** id가 겹쳐 받지 못한 여행 (같은 여행은 한 번만) */
  clashes: SkippedClash[];
}

/**
 * id가 겹쳐 받지 못한 여행.
 * - kind 'shared': 같이 쓰는 여행(남의 여행)을 받지 못했어요. 이 기기의 다른 여행이 같은 id를 써요.
 * - kind 'own': 내 계정의 여행을 이 기기에 받지 못했어요. 같이 쓰는 여행이 이 기기에서 같은 id를 써요(드문 경우).
 */
export interface SkippedClash {
  kind: 'shared' | 'own';
  /** 받지 못한 여행의 주인 */
  ownerId: string;
  /** 서버 여행 id (= 이 기기에서 겹치는 여행 id) */
  tripId: string;
  /** 받지 못한 여행의 이름 (서버 값을 읽을 수 없으면 '') */
  name: string;
  /** 이 기기에서 그 id를 쓰는 여행의 이름 (기기에 없으면 null) */
  localName: string | null;
  /**
   * rehome(내 기기 여행을 새 id로 옮기기)으로 풀 수 있는지.
   * 이 기기 여행이 내 여행(같이 쓰는 남의 여행이 아님)이고 기기에 있을 때만 true예요.
   * 내 여행에 멤버가 있는지는 서버에 물어야 해서 collab.resolveSkippedClash가 한 번 더 확인해요.
   */
  resolvable: boolean;
}

/** 같이 쓰는 여행(남의 여행)의 주인과 내 역할. 여행 payload에는 넣지 않고 동기화 메타에만 둬요. */
export interface TripAccessEntry {
  ownerId: string;
  role: TripRole;
}
/** 기기 여행 id → 같이 쓰는 여행 정보 (내 여행은 들어가지 않아요) */
export type AccessMap = Record<string, TripAccessEntry>;

/** 서버의 여행 하나를 가리켜요 */
export interface TripRef {
  ownerId: string;
  id: string;
}

const baseKey = (userId: string) => `cloud:base:${userId}`;
const syncedKey = (userId: string) => `cloud:last-synced:${userId}`;
const accessKey = (userId: string) => `cloud:access:${userId}`;
export const DEVICE_OWNER_KEY = 'cloud:device-owner';
/** 자동으로 올리지 않는 기기 여행 id 목록 (같이 편집이 끝나 남긴 사본). 계정과 상관없이 이 기기 기준이에요. */
export const LOCAL_ONLY_KEY = 'cloud:local-only';
/**
 * 계정별: 이 계정으로 올리지도 받지도 않는 기기 여행 id (계정 전환 "합치기" 때 이전 계정이 멤버로 참여한 여행).
 * 그 여행은 기기에 그대로 남고, 이전 계정으로 다시 로그인하면 이어서 같이 써요.
 */
export const heldKey = (userId: string) => `cloud:held:${userId}`;

/**
 * 되돌리기 창: 같이 쓰는 여행을 지운 뒤(토스트 "되돌리기" 6초) 이 시간이 지나기 전에는 서버에 알리지 않아요.
 * 소유자의 삭제(묘비)와 편집자의 나가기(leave_trip)가 해당해요. 토스트(src/ui/toast.tsx)의 6초에 여유 1초를 더했어요.
 */
export const UNDO_WINDOW_MS = 7_000;

const noop = () => undefined;

/** base 키: 내 여행은 여행 id 그대로(옛 기록과 같아요), 남의 여행은 `소유자:id` (id가 겹쳐도 섞이지 않게) */
export function recordKey(me: string, ownerId: string | undefined, id: string): string {
  return !ownerId || ownerId === me ? id : `${ownerId}:${id}`;
}

// ═════════════════════════════ CloudSync ═════════════════════════════

/** 돌고 있는 판 (scope가 없으면 전체) */
interface RunEntry {
  scope: TripRef | undefined;
  promise: Promise<SyncReport>;
}

export class CloudSync {
  private base: BaseMap | null = null;
  private access: AccessMap | null = null;
  /** 마지막으로 읽거나 저장한 때의 base·access (저장할 때 다른 탭이 바꾼 항목을 덮어쓰지 않으려고 비교해요) */
  private baseSnap: BaseMap = {};
  private accessSnap: AccessMap = {};
  private localOnly: Set<string> | null = null;
  private held: Set<string> | null = null;
  private running: RunEntry | null = null;
  private queuedFull: Promise<SyncReport> | null = null;
  /** 판과 detach·rehome이 한 번에 하나씩만 돌게 이어 붙여요 */
  private tail: Promise<unknown> = Promise.resolve();
  /** 기기에서 지운 같이 쓰는 여행이 처음 보인 때 (되돌리기 창) */
  private removedAt = new Map<string, number>();
  /** 나가는 중인 여행 id (판이 먼저 알아채도 이유를 left로 남겨요) */
  private leaving = new Set<string>();
  /** 이 CloudSync가 사본으로 바꾼 여행 (같은 여행을 두 번 옮기지 않고 같은 사본을 돌려줘요) */
  private detachedBy = new Map<string, DetachedTrip>();
  /** 올리기가 역할로 거절된(TD003) 여행 base 키. 역할이 바뀔 때까지 올리지 않아요. */
  private readOnly = new Set<string>();

  constructor(
    private deps: {
      local: LocalTrips;
      remote: RemoteTrips;
      meta: SyncMeta;
      userId: string;
      now: () => Date;
      /** 사본 id 만들기 (테스트에서 고정) */
      newId?: () => string;
      /** 내 여행에 다른 멤버가 있는지 (있으면 지운 것을 되돌리기 창이 끝난 뒤에 알려요) */
      isShared?: (ref: TripRef) => boolean;
    },
  ) {}

  private async loadBase(): Promise<BaseMap> {
    if (!this.base) this.base = (await this.deps.meta.get<BaseMap>(baseKey(this.deps.userId))) ?? {};
    return this.base;
  }

  private async loadAccess(): Promise<AccessMap> {
    if (!this.access) this.access = (await this.deps.meta.get<AccessMap>(accessKey(this.deps.userId))) ?? {};
    return this.access;
  }

  private async loadLocalOnly(): Promise<Set<string>> {
    if (!this.localOnly) this.localOnly = new Set((await this.deps.meta.get<string[]>(LOCAL_ONLY_KEY)) ?? []);
    return this.localOnly;
  }

  private async loadHeld(): Promise<Set<string>> {
    if (!this.held) this.held = new Set((await this.deps.meta.get<string[]>(heldKey(this.deps.userId))) ?? []);
    return this.held;
  }

  /** 다른 탭이 고쳤을 수 있어서 판을 시작할 때마다 기기 메타에서 다시 읽어요 (기기 메타를 지운 "초기화" 뒤에도 맞아요) */
  private async refresh(): Promise<void> {
    const { meta, userId } = this.deps;
    this.base = (await meta.get<BaseMap>(baseKey(userId))) ?? {};
    this.baseSnap = { ...this.base };
    this.access = (await meta.get<AccessMap>(accessKey(userId))) ?? {};
    this.accessSnap = { ...this.access };
    const localOnly = await this.loadLocalOnly();
    const held = await this.loadHeld();
    localOnly.clear();
    ((await meta.get<string[]>(LOCAL_ONLY_KEY)) ?? []).forEach((id) => localOnly.add(id));
    held.clear();
    ((await meta.get<string[]>(heldKey(userId))) ?? []).forEach((id) => held.add(id));
  }

  /** 자동으로 올리지 않는 여행 id를 바로 저장해요 (읽고-고치고-쓰기라 다른 탭이 더한 id를 지우지 않아요) */
  private async updateLocalOnly(mutate: (ids: Set<string>) => void): Promise<void> {
    const stored = new Set((await this.deps.meta.get<string[]>(LOCAL_ONLY_KEY)) ?? []);
    mutate(stored);
    await this.deps.meta.set(LOCAL_ONLY_KEY, [...stored]);
    const mine = await this.loadLocalOnly();
    mine.clear();
    stored.forEach((id) => mine.add(id));
  }

  private async updateHeld(mutate: (ids: Set<string>) => void): Promise<void> {
    const key = heldKey(this.deps.userId);
    const stored = new Set((await this.deps.meta.get<string[]>(key)) ?? []);
    mutate(stored);
    await this.deps.meta.set(key, [...stored]);
    const mine = await this.loadHeld();
    mine.clear();
    stored.forEach((id) => mine.add(id));
  }

  /**
   * base·access를 저장해요. 이번 판에서 바꾸지 않은 항목은 메타에 있는 값(다른 탭이 바꾼 것)을 따라요.
   * (local-only·held는 바꿀 때 바로 저장해요 — updateLocalOnly·updateHeld)
   */
  private async saveBase(): Promise<void> {
    if (this.base) this.baseSnap = await this.mergeSave(baseKey(this.deps.userId), this.base, this.baseSnap);
    if (this.access) this.accessSnap = await this.mergeSave(accessKey(this.deps.userId), this.access, this.accessSnap);
  }

  private async mergeSave<T>(key: string, memory: Record<string, T>, snapshot: Record<string, T>): Promise<Record<string, T>> {
    const stored = (await this.deps.meta.get<Record<string, T>>(key)) ?? {};
    const merged: Record<string, T> = {};
    for (const id of new Set([...Object.keys(memory), ...Object.keys(stored), ...Object.keys(snapshot)])) {
      const touched = memory[id] !== snapshot[id]; // 항목은 바꿀 때 새 객체로 넣어요
      const pick = touched ? memory[id] : stored[id];
      if (pick !== undefined) merged[id] = pick;
    }
    await this.deps.meta.set(key, merged);
    for (const id of Object.keys(memory)) delete memory[id];
    Object.assign(memory, merged); // 판이 들고 있는 같은 객체를 그대로 써요
    return { ...merged };
  }

  /** 한 번에 하나씩 (판·detach·rehome이 같은 base·access를 동시에 고치지 않게) */
  private exclusive<T>(task: () => Promise<T>): Promise<T> {
    const result = this.tail.then(task, task);
    this.tail = result.then(noop, noop);
    return result;
  }

  /** 같이 쓰는 여행 목록 (기기 여행 id → 주인·역할). 네트워크 없이 읽어요. */
  async accessMap(): Promise<AccessMap> {
    return { ...(await this.loadAccess()) };
  }

  /** 자동으로 올리지 않는 기기 여행 id */
  async localOnlyIds(): Promise<string[]> {
    return [...(await this.loadLocalOnly())];
  }

  /** 기기 여행이 서버의 어느 여행인지 (같이 쓰는 여행이면 주인이 달라요) */
  async refOf(localId: string): Promise<TripRef> {
    const entry = (await this.loadAccess())[localId];
    return { ownerId: entry?.ownerId ?? this.deps.userId, id: localId };
  }

  /** 마지막으로 맞춘 서버 rev (실시간 신호가 내 쓰기의 메아리인지 볼 때). 모르면 undefined */
  async remoteRevOf(ref: TripRef): Promise<number | undefined> {
    return (await this.loadBase())[recordKey(this.deps.userId, ref.ownerId, ref.id)]?.remoteRev;
  }

  /** 이 계정으로 올리지도 받지도 않는 기기 여행 id (계정 전환 때 남의 여행) */
  async heldIds(): Promise<string[]> {
    return [...(await this.loadHeld())];
  }

  /**
   * 계정 전환: 이전 계정이 멤버로 참여한 여행(주인이 이전 계정이 아님) 중 이 기기에 있는 것의 id.
   * 지금 계정도 같은 여행의 멤버로 알고 있으면 빼요(그건 지금 계정의 같이 쓰는 여행이에요).
   */
  async joinedByAccount(previousUserId: string): Promise<string[]> {
    if (!previousUserId || previousUserId === this.deps.userId) return [];
    const previous = (await this.deps.meta.get<AccessMap>(accessKey(previousUserId))) ?? {};
    const mine = await this.loadAccess();
    const localIds = new Set(this.deps.local.list().map((trip) => trip.id));
    return Object.keys(previous).filter((id) => localIds.has(id) && !mine[id]);
  }

  /** 이 기기 여행을 이 계정의 동기화에서 빼 둬요 (계정 전환 "합치기"). 지우지 않아요. */
  async holdBack(ids: readonly string[]): Promise<void> {
    if (ids.length === 0) return;
    await this.updateHeld((held) => ids.forEach((id) => held.add(id)));
  }

  /** 기기 사본을 내 계정에 올려도 된다고 사용자가 고르면 불러요 (다음 동기화 때 내 여행으로 올라가요). */
  async allowUpload(localId: string): Promise<void> {
    await this.updateLocalOnly((set) => void set.delete(localId));
  }

  /** 이 계정이 서버와 맞춘 여행 id (사진은 이 여행 것만 계정에 올려요. 샘플·빼 둔 여행·앞 계정 여행은 들어가지 않아요) */
  async syncedTripIds(): Promise<Set<string>> {
    const base = await this.loadBase();
    const skip = new Set([...(await this.loadLocalOnly()), ...(await this.loadHeld())]);
    const ids = Object.entries(base).flatMap(([key, entry]) => (entry.trip ? [entry.id ?? key] : []));
    return new Set(ids.filter((id) => !skip.has(id)));
  }

  /** 아직 서버에 올리지 않은 기기 변경 수 (네트워크 없이 계산해요) */
  async pendingCount(): Promise<number> {
    const base = await this.loadBase();
    const access = await this.loadAccess();
    const localOnly = await this.loadLocalOnly();
    const held = await this.loadHeld();
    const me = this.deps.userId;
    const locals = this.deps.local.list().filter((trip) => !trip.isSample && !localOnly.has(trip.id) && !held.has(trip.id));
    const keys = new Set<string>();
    let count = 0;
    for (const trip of locals) {
      const key = recordKey(me, access[trip.id]?.ownerId, trip.id);
      keys.add(key);
      const entry = base[key];
      if (this.readOnly.has(key)) continue; // 역할로 올릴 수 없는 여행은 올릴 것으로 세지 않아요
      if (!entry?.trip || stamp(entry.trip) !== stamp(trip)) count += 1;
    }
    for (const [key, entry] of Object.entries(base)) if (entry.trip && !keys.has(key)) count += 1;
    return count;
  }

  /**
   * 한 번 동기화해요. 동시에 여러 번 불러도 한 번만 돌아요.
   * 돌고 있는 것이 여행 하나만 받는 판이면 그 결과를 쓰지 않고 끝난 뒤 전체를 새로 돌아요.
   * fresh면 돌고 있는 판의 결과도 쓰지 않아요 (방금 서버에서 바뀐 것을 꼭 봐야 할 때: 초대 수락·id 옮기기).
   */
  sync(options: { fresh?: boolean } = {}): Promise<SyncReport> {
    const running = this.running;
    if (!running) return this.start();
    if (!options.fresh && !running.scope) return running.promise;
    this.queuedFull ??= this.startAfterRunning().finally(() => {
      this.queuedFull = null;
    });
    return this.queuedFull;
  }

  /**
   * 여행 하나만 다시 받아 맞춰요 (실시간 신호·초대 수락 뒤). 돌고 있는 판이 있으면 끝난 뒤에 새로 받아요
   * (돌고 있는 판은 이 여행이 바뀌기 전의 목록을 쓰고 있을 수 있어요).
   * 서버 어댑터가 하나 받기(get)를 못 하면 전체 목록으로 대신해요.
   */
  syncTrip(ref: TripRef): Promise<SyncReport> {
    return this.startAfterRunning(ref);
  }

  private async startAfterRunning(scope?: TripRef): Promise<SyncReport> {
    while (this.running) await this.running.promise.then(noop, noop);
    return this.start(scope);
  }

  private start(scope?: TripRef): Promise<SyncReport> {
    if (this.running) return this.running.promise;
    const entry: RunEntry = {
      scope,
      promise: this.exclusive(() => this.run(scope)).finally(() => {
        if (this.running === entry) this.running = null;
      }),
    };
    this.running = entry;
    return entry.promise;
  }

  /** 나가는 중이에요: 이 사이에 판이 먼저 알아채도 사본 알림 이유는 left예요 (collab.leaveTrip이 서버에 나가기 전에 불러요) */
  beginLeave(localId: string): void {
    this.leaving.add(localId);
  }

  /** 나가지 못했어요 (서버가 거절·네트워크) */
  endLeave(localId: string): void {
    this.leaving.delete(localId);
  }

  /**
   * 같이 쓰는 여행을 이 기기의 내 사본(새 id)으로 바꿔요. 사본은 자동으로 올리지 않아요.
   * 나가기를 서버에 알린 뒤(leave_trip) 화면이 불러요. 같이 쓰는 여행이 아니면 아무것도 하지 않아요.
   */
  detach(localId: string, reason: DetachedTrip['reason']): Promise<DetachedTrip | null> {
    // 돌고 있는 판과 겹치지 않게 같은 줄에 세워요 (판이 이미 사본으로 바꿨으면 그 사본을 돌려줘요)
    return this.exclusive(async () => {
      await this.refresh();
      const access = await this.loadAccess();
      const base = await this.loadBase();
      const entry = access[localId];
      if (!entry) {
        this.leaving.delete(localId);
        return this.detachedBy.get(localId) ?? null;
      }
      const trip = this.deps.local.list().find((item) => item.id === localId);
      const result = trip ? await this.copyToLocal(trip, entry.ownerId, reason) : null;
      delete base[recordKey(this.deps.userId, entry.ownerId, localId)];
      delete access[localId];
      this.leaving.delete(localId);
      await this.saveBase();
      return result;
    });
  }

  /**
   * 사본을 만들어요. 옮기기 전에 local-only를 먼저 저장해서, 이 판이 뒤에서 실패해도 사본이 내 계정에 올라가지 않아요.
   * (base·access 정리와 저장은 부르는 쪽이 바로 이어서 해요)
   */
  private async copyToLocal(trip: Trip, ownerId: string, reason: DetachedTrip['reason']): Promise<DetachedTrip> {
    const toId = this.deps.newId?.() ?? newId('trip');
    const copyName = detachedCopyName(trip.name);
    await this.updateLocalOnly((ids) => void ids.add(toId));
    await this.moveLocal(trip, { ...trip, id: toId, name: copyName });
    const detached: DetachedTrip = { fromId: trip.id, toId, name: trip.name, copyName, ownerId, reason: this.leaving.has(trip.id) ? 'left' : reason };
    this.detachedBy.set(trip.id, detached);
    return detached;
  }

  /** 기기 여행을 새 id로 옮겨요 (사진도 함께, 할 수 있으면) */
  private async moveLocal(trip: Trip, copy: Trip): Promise<void> {
    if (this.deps.local.replaceId) await this.deps.local.replaceId(trip.id, copy);
    else {
      await this.deps.local.apply([copy]);
      await this.deps.local.remove(trip.id);
    }
  }

  /**
   * id가 겹쳐 같이 쓰는 여행을 받지 못할 때(SkippedClash 'shared'): 이 기기의 내 여행을 새 id로 옮겨요.
   * 이름·내용·사진은 그대로예요. 다음 동기화에서
   *   - 새 id의 여행이 내 여행으로 올라가고(기기 사본이었으면 계속 기기에만 남아요),
   *   - 내 계정의 예전 id 여행은 서버에서 지워져요(묘비 — 옮긴 것과 같아요. 내 다른 기기에서도 새 id로 바뀌어요),
   *   - 그 뒤 같이 쓰는 여행을 예전 id로 받아요.
   * 같이 쓰는 남의 여행이거나 기기에 없으면 아무것도 하지 않고 null이에요.
   * 내 여행에 멤버가 있는지(옮기면 멤버에게서 사라져요)는 부르는 쪽이 서버에 확인해요.
   * 주의: 내 다른 기기에서 예전 id에 묶인 사진은 따라오지 않아요(사진은 기기마다 있어요).
   */
  rehome(localId: string): Promise<{ fromId: string; toId: string } | null> {
    return this.exclusive(async () => {
      await this.refresh();
      if ((await this.loadAccess())[localId]) return null;
      const trip = this.deps.local.list().find((item) => item.id === localId);
      if (!trip || trip.isSample) return null;
      const toId = this.deps.newId?.() ?? newId('trip');
      await this.moveLocal(trip, { ...trip, id: toId });
      await this.updateLocalOnly((ids) => {
        if (ids.delete(localId)) ids.add(toId);
      });
      await this.updateHeld((ids) => {
        if (ids.delete(localId)) ids.add(toId);
      });
      await this.saveBase();
      return { fromId: localId, toId };
    });
  }

  private async run(scope?: TripRef): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, pulled: 0, merged: 0, deleted: 0, conflicts: [], skippedInvalid: 0, detached: [], left: 0, skippedClash: 0, clashes: [] };
    // 올리는 사이에 서버가 또 바뀌면(push 거절) 다시 받아서 한 번 더 맞춰요.
    for (let pass = 0; pass < 3; pass += 1) {
      report.clashes = []; // 겹침은 마지막 판의 것만 남겨요
      const retry = await this.pass(report, scope);
      if (!retry) break;
    }
    report.skippedClash = report.clashes.filter((clash) => clash.kind === 'shared').length;
    if (!scope) await this.deps.meta.set(syncedKey(this.deps.userId), this.deps.now().toISOString());
    return report;
  }

  private async listRemote(scope: TripRef | undefined): Promise<RemoteTripRecord[]> {
    if (scope && this.deps.remote.get) {
      const one = await this.deps.remote.get(scope.ownerId, scope.id);
      return one ? [{ ...one, ownerId: one.ownerId ?? scope.ownerId }] : [];
    }
    return this.deps.remote.list();
  }

  /** 기기에서 지운 여행의 되돌리기 창이 아직 열려 있는지. 처음 보면 지금부터 재요. */
  private undoWindowOpen(key: string): boolean {
    const now = this.deps.now().getTime();
    const first = this.removedAt.get(key);
    if (first === undefined) {
      this.removedAt.set(key, now);
      return true;
    }
    return now - first < UNDO_WINDOW_MS;
  }

  private async pass(report: SyncReport, scope?: TripRef): Promise<boolean> {
    const me = this.deps.userId;
    await this.refresh();
    const base = await this.loadBase();
    const access = await this.loadAccess();
    const localOnly = await this.loadLocalOnly();
    const held = await this.loadHeld();
    const remoteList = (await this.listRemote(scope)).filter((record) => !held.has(record.id)); // 계정 전환으로 빼 둔 여행 id는 받지 않아요
    const allLocal = this.deps.local.list();
    const localIds = new Set(allLocal.map((trip) => trip.id));
    const localName = (id: string) => allLocal.find((trip) => trip.id === id)?.name ?? null;
    const clash = (kind: SkippedClash['kind'], record: RemoteTripRecord, ownerId: string, resolvable: boolean) => {
      if (report.clashes.some((item) => item.ownerId === ownerId && item.tripId === record.id)) return;
      report.clashes.push({ kind, ownerId, tripId: record.id, name: record.trip?.name ?? '', localName: localName(record.id), resolvable });
    };

    const remote = new Map<string, RemoteTripRecord>();
    for (const record of remoteList) {
      const ownerId = record.ownerId ?? me;
      const key = recordKey(me, ownerId, record.id);
      if (ownerId !== me) {
        const mapped = access[record.id];
        if (mapped && mapped.ownerId !== ownerId) {
          if (!record.deleted) clash('shared', record, ownerId, false); // 다른 사람의 같은 id 여행이 이미 이 기기에 있어요
          continue;
        }
        if (!mapped) {
          // 처음 보는 같이 쓰는 여행. 이 기기의 여행이나 살아 있는 내 서버 여행과 id가 겹치면 받지 않아요(내 기록을 남의 여행에 섞지 않게).
          // 내 서버 여행이 묘비뿐이고 기기에도 없으면(옮겼거나 지움) 받아요.
          if (record.deleted) continue; // 지워진 여행에 새로 들어가지 않아요
          const ownLive = remoteList.some((other) => (other.ownerId ?? me) === me && other.id === record.id && !other.deleted);
          if (ownLive || base[record.id]?.trip || localIds.has(record.id)) {
            const occupant = allLocal.find((trip) => trip.id === record.id);
            clash('shared', record, ownerId, Boolean(occupant && !occupant.isSample));
            continue;
          }
          access[record.id] = { ownerId, role: record.role ?? 'editor' };
          this.detachedBy.delete(record.id); // 다시 들어왔어요
        } else if (record.role && record.role !== mapped.role) {
          access[record.id] = { ...mapped, role: record.role };
          this.readOnly.delete(key); // 역할이 바뀌었으니 다시 올려 봐요
        }
      }
      remote.set(key, record);
    }
    // 같이 쓰는 여행이 쓰는 id의 내 서버 여행은 이 기기에 받지 않아요 (두 여행이 기기의 한 자리에 섞이지 않게)
    for (const [key, record] of remote) {
      if ((record.ownerId ?? me) !== me || !access[record.id]) continue;
      remote.delete(key);
      if (!record.deleted) clash('own', record, me, false);
    }

    const local = new Map<string, Trip>();
    for (const trip of allLocal) {
      if (localOnly.has(trip.id) || held.has(trip.id)) continue;
      local.set(recordKey(me, access[trip.id]?.ownerId, trip.id), trip);
    }
    /** 키 → 서버 여행 */
    const refOfKey = (key: string): TripRef => {
      const record = remote.get(key);
      if (record) return { ownerId: record.ownerId ?? me, id: record.id };
      const entry = base[key];
      if (entry?.ownerId && entry.id) return { ownerId: entry.ownerId, id: entry.id };
      const trip = local.get(key);
      if (trip) return { ownerId: access[trip.id]?.ownerId ?? me, id: trip.id };
      return { ownerId: me, id: key };
    };
    const scopeKey = scope ? recordKey(me, scope.ownerId, scope.id) : null;
    const keys = scopeKey ? new Set([scopeKey]) : new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)]);

    const toApply: Trip[] = [];
    const afterApply: (() => void)[] = [];
    const pushes: { key: string; ref: TripRef; input: PushInput; baseTrip: Trip | null; conflicts: SyncConflict[]; merged: boolean }[] = [];
    let retry = false;

    const forgetShared = (key: string, id: string) => {
      delete base[key];
      delete access[id];
    };

    for (const key of keys) {
      const ref = refOfKey(key);
      const shared = ref.ownerId !== me;
      let record = remote.get(key);
      const current = local.get(key);
      if (shared && !record && current && !scope && this.deps.remote.get) {
        // 쪽 사이에 한 줄이 빠진 목록일 수 있어요(받는 도중 앞 행이 지워지면 한 줄이 밀려요). 사본으로 바꾸기 전에 하나 받기로 확인해요.
        const confirmed = await this.deps.remote.get(ref.ownerId, ref.id);
        if (confirmed) {
          record = { ...confirmed, ownerId: confirmed.ownerId ?? ref.ownerId };
          remote.set(key, record);
        }
      }
      if (record?.invalid) report.skippedInvalid += 1;

      if (shared) {
        // 같이 쓰는 여행만의 규칙: 사본 남기기·나가기 (서버에 남의 여행을 지우거나 새로 만들지 않아요)
        if (!record || record.deleted) {
          // 목록에 없음(빠짐·나감·소유자 탈퇴) 또는 소유자가 지움 → 기기에 내 사본을 남겨요
          if (current) report.detached.push(await this.copyToLocal(current, ref.ownerId, record?.deleted ? 'deleted' : 'removed'));
          forgetShared(key, ref.id);
          if (current) await this.saveBase(); // 사본과 같이 바로 남겨요 (뒤에서 실패해도 사본이 내 여행으로 올라가지 않아요)
          continue;
        }
        if (!current && base[key]) {
          // 기기에서 지웠어요 → 되돌리기 창이 끝난 뒤, 서버의 여행은 그대로 두고 나가요
          if (this.undoWindowOpen(key)) continue;
          if (this.deps.remote.leave) await this.deps.remote.leave(ref.ownerId, ref.id);
          forgetShared(key, ref.id);
          this.removedAt.delete(key);
          report.left += 1;
          continue;
        }
      }

      const decision = reconcileTrip(base[key], current, record);
      const entryFor = (remoteRev: number, trip: Trip | null): BaseEntry => (shared ? { remoteRev, trip, ownerId: ref.ownerId, id: ref.id } : { remoteRev, trip });
      switch (decision.action) {
        case 'none':
          break;
        case 'forget':
          delete base[key];
          break;
        case 'pull': {
          const trip = decision.record.trip;
          if (!trip) break;
          toApply.push(trip);
          afterApply.push(() => {
            base[key] = entryFor(decision.record.rev, trip);
          });
          report.pulled += 1;
          report.conflicts.push(...decision.conflicts);
          break;
        }
        case 'pull-delete': {
          if (current && stamp(current) === stamp(this.deps.local.list().find((trip) => trip.id === ref.id))) {
            await this.deps.local.remove(ref.id);
            base[key] = entryFor(decision.record.rev, null);
            report.deleted += 1;
          }
          break;
        }
        case 'push':
          if (this.readOnly.has(key)) break;
          pushes.push({ key, ref, input: { id: ref.id, ownerId: ref.ownerId, trip: decision.trip, expectedRev: decision.expectedRev, updatedAt: decision.trip.updatedAt }, baseTrip: decision.trip, conflicts: decision.conflicts, merged: false });
          break;
        case 'push-delete':
          // 같이 쓰는 내 여행의 삭제(묘비)는 되돌리기 창이 끝난 뒤에 보내요 (그 전에 보내면 멤버가 사본을 받고, 되돌려도 중복이 생겨요)
          if (this.deps.isShared?.(ref) && this.undoWindowOpen(key)) break;
          pushes.push({ key, ref, input: { id: ref.id, ownerId: ref.ownerId, trip: null, expectedRev: decision.expectedRev, updatedAt: this.deps.now().toISOString() }, baseTrip: null, conflicts: [], merged: false });
          break;
        case 'merge':
          if (this.readOnly.has(key)) break;
          toApply.push(decision.trip);
          pushes.push({ key, ref, input: { id: ref.id, ownerId: ref.ownerId, trip: decision.trip, expectedRev: decision.expectedRev, updatedAt: decision.trip.updatedAt }, baseTrip: decision.trip, conflicts: decision.conflicts, merged: true });
          break;
      }
    }

    // 다시 보이거나 정리된 여행은 되돌리기 창 기록에서 빼요
    for (const key of [...this.removedAt.keys()]) if (local.has(key) || !base[key]) this.removedAt.delete(key);

    // 받은 것·합친 것을 기기에 써요. 그 사이 사용자가 같은 여행을 고쳤으면 건너뛰어요(다음에 다시 맞춰요).
    if (toApply.length > 0) {
      const fresh = new Map(this.deps.local.list().map((trip) => [trip.id, trip] as const));
      const before = new Map(allLocal.map((trip) => [trip.id, trip] as const));
      const safe = toApply.filter((trip) => stamp(fresh.get(trip.id)) === stamp(before.get(trip.id)));
      const safeIds = new Set(safe.map((trip) => trip.id));
      if (safe.length > 0) await this.deps.local.apply(safe);
      afterApply.forEach((fn) => fn());
      for (const trip of toApply) {
        if (!safeIds.has(trip.id)) {
          // 적용하지 못한 pull은 base를 되돌려 다음 번에 다시 받게 해요
          const key = recordKey(me, access[trip.id]?.ownerId, trip.id);
          const entry = base[key];
          if (entry?.trip === trip) delete base[key];
          retry = true;
        }
      }
      for (let index = pushes.length - 1; index >= 0; index -= 1) {
        const push = pushes[index];
        if (push?.merged && !safeIds.has(push.ref.id)) pushes.splice(index, 1);
      }
    }

    for (const push of pushes) {
      const shared = push.ref.ownerId !== me;
      const result = await this.deps.remote.push(push.input);
      if (result.ok) {
        base[push.key] = shared ? { remoteRev: result.rev, trip: push.baseTrip, ownerId: push.ref.ownerId, id: push.ref.id } : { remoteRev: result.rev, trip: push.baseTrip };
        if (push.merged) report.merged += 1;
        else if (push.baseTrip) report.pushed += 1;
        else report.deleted += 1;
        report.conflicts.push(...push.conflicts);
      } else if ('denied' in result) {
        // 빠진 여행에 쓰려 했어요(TD002) → 기기 사본으로 남겨요. 역할로 못 하는 일(TD003)은 다시 시도하지 않아요.
        if (result.denied === 'no-access' && shared) {
          const trip = this.deps.local.list().find((item) => item.id === push.ref.id);
          if (trip) report.detached.push(await this.copyToLocal(trip, push.ref.ownerId, 'removed'));
          forgetShared(push.key, push.ref.id);
          if (trip) await this.saveBase();
        } else if (result.denied === 'forbidden') this.readOnly.add(push.key); // 읽기만 되는 역할: 역할이 바뀔 때까지 다시 올리지 않아요
      } else {
        retry = true;
      }
    }

    await this.saveBase();
    return retry;
  }
}

// ═════════════════════════════ 충돌 고르기 ═════════════════════════════

/** 고른 쪽 값을 여행에 넣어요 (순수 함수). */
export function applyConflictChoice(trip: Trip, conflict: SyncConflict, choice: 'local' | 'remote'): Trip {
  const value = choice === 'local' ? conflict.local : conflict.remote;
  const replace = <T>(items: readonly T[], keyOf: (item: T) => string): T[] => {
    const rest = items.filter((item) => keyOf(item) !== conflict.id);
    return value ? [...rest, value as T] : rest;
  };
  switch (conflict.kind) {
    case 'trip':
      return value
        ? { ...trip, ...(value as Partial<Trip>), places: trip.places, schedule: trip.schedule, visits: trip.visits, notes: trip.notes, expenses: trip.expenses, packing: trip.packing, deleted: trip.deleted }
        : trip;
    case 'place':
      return { ...trip, places: replace(trip.places, (item) => item.id) };
    case 'schedule':
      return { ...trip, schedule: replace(trip.schedule, (item) => item.id) };
    case 'visit':
      return { ...trip, visits: replace(trip.visits, (item) => item.id) };
    case 'note':
      return { ...trip, notes: replace(trip.notes, (item) => item.date) };
    case 'expense':
      return { ...trip, expenses: replace(trip.expenses ?? [], (item) => item.id) };
    case 'packing':
      return { ...trip, packing: replace(trip.packing ?? [], (item) => item.id) };
    case 'deleted':
      return trip;
  }
}

// ═════════════════════════════ 상태 저장소 (UI용) ═════════════════════════════

export type CloudState = 'idle' | 'syncing' | 'offline' | 'error';
export type CloudIssue = 'account-switch' | 'auth' | 'server' | 'invalid-remote' | null;

export interface CloudStatus {
  /** 클라우드 설정됨 + 로그인 + 사용자가 동기화를 켬 */
  enabled: boolean;
  state: CloudState;
  lastSyncedAt: string | null;
  /** 아직 올리지 않은 기기 변경 수 */
  pending: number;
  /** 사용자가 고를 수 있는 같은 항목 충돌 */
  conflicts: SyncConflict[];
  issue: CloudIssue;
  /** 화면에 보여 줄 한 줄 (해요체) */
  message: string | null;
  /** id가 겹쳐 받지 못한 여행 (마지막 전체 동기화 기준). 화면 숫자는 kind 'shared'만 세요. */
  clashes: SkippedClash[];
  /**
   * 계정 전환: 이전 계정이 멤버로 참여한 여행 중 이 기기에 있는 수.
   * "합치기"를 골라도 이 여행은 지금 계정에 올리지 않아요(기기에는 그대로, 이전 계정으로 다시 로그인하면 이어서 같이 써요).
   * issue가 'account-switch'일 때 채워요. 고른 뒤에도 마지막 값을 남겨요.
   */
  heldBack: number;
}

const INITIAL_STATUS: CloudStatus = { enabled: false, state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], issue: null, message: null, clashes: [], heldBack: 0 };
let status: CloudStatus = INITIAL_STATUS;
const statusListeners = new Set<() => void>();

function setStatus(patch: Partial<CloudStatus>): void {
  status = { ...status, ...patch };
  statusListeners.forEach((listener) => listener());
}

export function getCloudStatus(): CloudStatus {
  return status;
}

export function subscribeCloudStatus(listener: () => void): () => void {
  statusListeners.add(listener);
  return () => statusListeners.delete(listener);
}

export function useCloudStatus(): CloudStatus {
  return useSyncExternalStore(subscribeCloudStatus, getCloudStatus, getCloudStatus);
}

// ═════════════════════════════ 앱 연결 ═════════════════════════════

export function storeLocalTrips(store: AppStore): LocalTrips {
  return {
    list: () => store.getState().trips,
    apply: async (trips) => {
      await store.importTrips(trips, [], { overwrite: true });
    },
    remove: async (id) => {
      store.removeTrip(id);
      await store.flush();
    },
    update: (id, updater) => {
      store.updateTrip(id, updater);
    },
    restore: (trip) => {
      if (!store.getTrip(trip.id)) store.putTrip(trip);
    },
    replaceId: async (fromId, copy) => {
      // 사본을 먼저 쓰고, 이 기기의 사진을 사본으로 옮긴 뒤 원래 여행을 지워요 (사진 파일은 그대로예요)
      await store.importTrips([copy], [], { overwrite: true });
      for (const photo of store.getState().photos) if (photo.tripId === fromId) store.updatePhoto(photo.id, { tripId: copy.id });
      store.removeTrip(fromId);
      await store.flush();
    },
  };
}

export function storeSyncMeta(store: AppStore): SyncMeta {
  return {
    get: (key) => store.repository.getMeta(key),
    set: (key, value) => store.repository.setMeta(key, value),
  };
}

interface Controller {
  store: AppStore;
  sync: CloudSync | null;
  userId: string | null;
  timer: ReturnType<typeof setTimeout> | null;
  failures: number;
  /** 같이 편집(멤버·실시간) 정리 */
  stopCollab: (() => void) | null;
}

let controller: Controller | null = null;

/** 지금 동기화 중인 계정과 CloudSync (같이 편집 API가 써요). 꺼져 있으면 null */
export function getSyncSession(): { store: AppStore; sync: CloudSync; userId: string } | null {
  if (!controller?.sync || !controller.userId) return null;
  return { store: controller.store, sync: controller.sync, userId: controller.userId };
}

/** 같이 쓰는 여행 목록을 화면 상태에 알려요 */
async function publishAccess(sync: CloudSync): Promise<void> {
  try {
    setCollabAccess(await sync.accessMap());
  } catch {
    /* 메타를 못 읽어도 동기화는 계속해요 */
  }
}

/** 사본 알림 문구 (docs/design/collab.md 9-1). title은 제목, message는 본문이에요. */
export const DETACH_MESSAGE: Record<DetachedTrip['reason'], { title: (name: string) => string; message: (copyName: string) => string }> = {
  removed: {
    title: (name) => `'${name}' 함께 편집이 끝났어요`,
    message: (copyName) => `소유자가 멤버에서 뺐거나 계정을 지웠어요. 지금까지의 내용은 이 기기에 '${copyName}'으로 남겼어요. 사본은 클라우드에 올리지 않아요.`,
  },
  deleted: {
    title: (name) => `소유자가 '${name}' 여행을 지웠어요`,
    message: (copyName) => `지금까지의 내용은 이 기기에 '${copyName}'으로 남겼어요. 사본은 클라우드에 올리지 않아요.`,
  },
  left: {
    title: (name) => `'${name}'에서 나왔어요`,
    message: (copyName) => `지금까지의 내용은 이 기기에 '${copyName}'으로 남겼어요. 사본은 클라우드에 올리지 않아요.`,
  },
};

/** 기기 메타: 확인을 누르기 전의 사본 안내 (새로고침해도 남아요). 이 기기 기준이에요. */
export const NOTICES_KEY = 'collab:notices';

const DETACH_REASONS: readonly string[] = ['removed', 'deleted', 'left'];

/** 메타에서 읽은 안내를 걸러요 (모양이 이상하면 버려요) */
function cleanNotices(value: unknown): CollabNotice[] {
  if (!Array.isArray(value)) return [];
  const out: CollabNotice[] = [];
  for (const item of value as Record<string, unknown>[]) {
    if (typeof item !== 'object' || item === null) continue;
    const text = (key: string): string | null => {
      const value = item[key];
      return typeof value === 'string' && value.length <= 400 ? value : null;
    };
    const id = text('id');
    const tripId = text('tripId');
    const fromId = text('fromId');
    const name = text('name');
    const copyName = text('copyName');
    const title = text('title');
    const message = text('message');
    const reason = text('reason');
    if (item.kind !== 'detached' || !id || !tripId || !fromId || name === null || copyName === null || !title || message === null || !reason || !DETACH_REASONS.includes(reason)) continue;
    out.push({ id, kind: 'detached', tripId, fromId, name, copyName, reason: reason as CollabNotice['reason'], title, message });
  }
  return out;
}

/**
 * 사본 안내를 기기 메타에 남겨요: 확인을 누를 때까지(dismissCollabNotice) 새로고침해도 다시 보여요.
 * 시작할 때 저장된 것을 불러오고(사본이 아직 있는 것만), 안내가 바뀔 때마다 저장해요. 돌려주는 함수로 멈춰요.
 */
function persistNotices(store: AppStore): () => void {
  const meta = storeSyncMeta(store);
  let ready = false;
  let last = getCollab().notices;
  const save = () => {
    last = getCollab().notices;
    void meta.set(NOTICES_KEY, last).catch(() => undefined);
  };
  void (async () => {
    try {
      const raw = await meta.get<unknown>(NOTICES_KEY);
      pushCollabNotices(cleanNotices(raw).filter((notice) => store.getTrip(notice.tripId)));
      if (raw !== undefined) last = []; // 걸러낸 것까지 반영해서 한 번 다시 저장해요
    } catch {
      /* 못 읽어도 새 안내는 화면에 나와요 */
    }
    ready = true;
    if (getCollab().notices !== last) save();
  })();
  const unsubscribe = subscribeCollab(() => {
    if (ready && getCollab().notices !== last) save();
  });
  return unsubscribe;
}

/** 기기 사본으로 바뀐 여행을 화면 알림으로 넘겨요 */
export function noticeDetached(detached: readonly DetachedTrip[]): void {
  pushCollabNotices(
    detached.map((item) => ({
      id: `detached:${item.toId}`,
      kind: 'detached',
      tripId: item.toId,
      fromId: item.fromId,
      name: item.name,
      copyName: item.copyName,
      reason: item.reason,
      title: DETACH_MESSAGE[item.reason].title(item.name),
      message: DETACH_MESSAGE[item.reason].message(item.copyName),
    })),
  );
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

async function refreshPending(): Promise<void> {
  if (!controller?.sync) {
    setStatus({ pending: 0 });
    return;
  }
  try {
    setStatus({ pending: await controller.sync.pendingCount() });
  } catch {
    /* 기기 메타를 못 읽어도 동기화 자체는 계속해요 */
  }
}

function schedule(delayMs: number): void {
  if (!controller) return;
  if (controller.timer) clearTimeout(controller.timer);
  controller.timer = setTimeout(() => {
    void syncNow();
  }, delayMs);
}

/**
 * 지금 바로 동기화해요. 꺼져 있거나 오프라인이면 아무것도 하지 않아요.
 * scope를 주면 그 여행 하나만 다시 받아 맞춰요(같이 편집 실시간 신호·초대 수락).
 * fresh면 돌고 있던 판의 결과를 쓰지 않고 새로 돌아요.
 */
export async function syncNow(scope?: TripRef, options: { fresh?: boolean } = {}): Promise<void> {
  const current = controller;
  if (!current?.sync || status.issue === 'account-switch') return;
  if (isOffline()) {
    setStatus({ state: 'offline', message: '오프라인이에요. 기기에 저장하고, 연결되면 올릴게요.' });
    return;
  }
  setStatus({ state: 'syncing', message: null });
  try {
    const report = scope ? await current.sync.syncTrip(scope) : await current.sync.sync(options);
    if (controller !== current) return;
    current.failures = 0;
    noticeDetached(report.detached);
    await publishAccess(current.sync);
    const known = new Set(status.conflicts.map((conflict) => conflict.key));
    const conflicts = [...status.conflicts, ...report.conflicts.filter((conflict) => !known.has(conflict.key))];
    setStatus({
      state: 'idle',
      lastSyncedAt: getNow().toISOString(),
      conflicts,
      // 겹침은 전체를 받아야 알 수 있어요. 여행 하나만 받았으면 그 여행의 겹침만 바꿔요
      clashes: scope ? [...status.clashes.filter((item) => item.ownerId !== scope.ownerId || item.tripId !== scope.id), ...report.clashes] : report.clashes,
      issue: report.skippedInvalid > 0 ? 'invalid-remote' : null,
      message: report.skippedInvalid > 0 ? `클라우드의 여행 ${report.skippedInvalid}개를 읽지 못해 그대로 뒀어요. 기기 기록은 그대로예요.` : null,
    });
  } catch (error) {
    if (controller !== current) return;
    current.failures += 1;
    const code = errorCode(error);
    const authError = code !== null && /^(PGRST301|28000|401)$/.test(code);
    setStatus({
      state: isOffline() ? 'offline' : 'error',
      issue: authError ? 'auth' : 'server',
      message: isOffline()
        ? '오프라인이에요. 기기에 저장하고, 연결되면 올릴게요.'
        : authError
          ? '로그인이 만료됐어요. 다시 로그인하면 이어서 올릴게요. 기기 기록은 그대로예요.'
          : code === COLLAB_ERRORS.requiresV2
            ? '같이 쓰는 여행이라 앱을 새로 고쳐야 올릴 수 있어요. 기기 기록은 그대로예요.'
            : '클라우드에 올리지 못했어요. 기기 기록은 그대로이고, 잠시 뒤 다시 시도해요.',
    });
    // 지수 백오프로 다시 시도 (최대 5분)
    schedule(Math.min(300_000, 5_000 * 2 ** Math.min(current.failures, 6)));
  }
  await refreshPending();
  // 동기화하는 사이에 생긴 변경이 남아 있으면 조금 뒤 한 번 더 올려요
  if (controller === current && current.failures === 0 && status.pending > 0) schedule(5_000);
}

async function activate(store: AppStore, userId: string): Promise<void> {
  if (!controller) return;
  const meta = storeSyncMeta(store);
  const owner = await meta.get<string>(DEVICE_OWNER_KEY);
  const { getSupabase } = await import('./client');
  const { SupabaseRemoteTrips } = await import('./remoteTrips');
  const client = await getSupabase();
  if (!controller || controller.userId !== userId) return;
  if (!client) {
    setStatus({ enabled: true, state: 'error', issue: 'server', message: '클라우드에 연결하지 못했어요. 기기 기록은 그대로예요.' });
    return;
  }
  controller.sync = new CloudSync({
    local: storeLocalTrips(store),
    remote: new SupabaseRemoteTrips(client, userId),
    meta,
    userId,
    now: getNow,
    isShared: (ref) => isSharedTrip(getCollab(), ref.id), // 같이 쓰는 내 여행의 삭제는 되돌리기 창이 끝난 뒤에 보내요
  });
  const lastSyncedAt = (await meta.get<string>(syncedKey(userId))) ?? null;
  if (owner && owner !== userId) {
    const heldBack = (await controller.sync.joinedByAccount(owner)).length;
    if (!controller || controller.userId !== userId) return;
    void publishDeviceAccess(store, ++accessEpoch, owner); // 계정을 고르기 전에도 이 기기 주인의 같이 쓰는 여행을 알아봐요
    setStatus({
      enabled: true,
      state: 'error',
      lastSyncedAt,
      heldBack,
      issue: 'account-switch',
      message: '이 기기의 기록은 다른 계정과 동기화했었어요. 이 계정에도 올릴지 골라 주세요. 아무것도 지우지 않았어요.',
    });
    await refreshPending();
    return;
  }
  if (!owner) await meta.set(DEVICE_OWNER_KEY, userId);
  setStatus({ enabled: true, lastSyncedAt, issue: null, message: null });
  await startCollabFor(controller, client, userId);
  await syncNow();
}

/** 같이 편집(멤버 목록·실시간)을 켜요. 실패해도 동기화는 그대로 해요. */
async function startCollabFor(current: Controller, client: unknown, userId: string): Promise<void> {
  accessEpoch += 1;
  // 세션(collab.ts)을 만든 뒤에 내 id를 알려요: me를 보고 도는 화면 effect(받은 초대·닉네임·미리보기)가 한 번에 세션을 써요
  resetCollab(null);
  if (current.sync) await publishAccess(current.sync);
  try {
    const { startCollab } = await import('./collab');
    if (controller !== current || current.userId !== userId || !current.sync) return;
    current.stopCollab = startCollab({ store: current.store, sync: current.sync, client, userId });
    setCollabMe(userId);
  } catch (error) {
    console.warn('[cloud] 같이 편집을 켜지 못했어요', error);
  }
}

/** 로그아웃·꺼짐 뒤에도 이 기기 주인(마지막으로 동기화한 계정)의 같이 쓰는 여행 목록을 메타에서 알려요 (편집자 여행이 owner로 보이지 않게) */
let accessEpoch = 0;
async function publishDeviceAccess(store: AppStore, epoch: number, ownerId?: string): Promise<void> {
  try {
    const meta = storeSyncMeta(store);
    const owner = ownerId ?? (await meta.get<string>(DEVICE_OWNER_KEY));
    if (!owner) return;
    const access = (await meta.get<AccessMap>(accessKey(owner))) ?? {};
    if (epoch !== accessEpoch || getCollab().me !== null) return; // 그 사이 로그인했거나 다시 바뀌었어요
    setCollabAccess({ ...access });
  } catch {
    /* 메타를 못 읽어도 화면은 그대로예요 */
  }
}

/** 이 기기에 남은 편집 링크 토큰을 지워요 (원래 토큰은 서버에 없고 기기에만 있어요 — 로그아웃·계정 전환 때) */
async function clearLinkTokens(store: AppStore, userId: string): Promise<void> {
  try {
    await storeSyncMeta(store).set(linksKey(userId), {});
  } catch {
    /* 못 지워도 로그아웃은 계속해요 */
  }
}

function deactivate(options: { signOut?: boolean } = {}): void {
  if (controller?.timer) clearTimeout(controller.timer);
  const previous = controller?.userId ?? null;
  if (controller) {
    controller.stopCollab?.();
    controller.stopCollab = null;
    controller.sync = null;
    controller.userId = null;
    controller.timer = null;
  }
  resetCollab(null);
  setStatus({ ...INITIAL_STATUS });
  if (controller) {
    const epoch = ++accessEpoch;
    void publishDeviceAccess(controller.store, epoch);
    if (options.signOut && previous) void clearLinkTokens(controller.store, previous);
  }
}

/**
 * 지금 동기화할 계정 id. 로그인했고 이 기기에서 동기화를 직접 끄지 않았으면 그 계정이에요.
 * 로그인하면 따로 켜지 않아도 바로 받아 오고(pull), 이후 고친 것은 저절로 올려요.
 */
export function cloudSyncTarget(auth: AuthState, preferences: Preferences): string | null {
  // 남은 로그인으로만 본 상태(kept)면 접속 표를 새로 받은 뒤에 시작해요
  if (auth.status !== 'signed-in' || !auth.user || auth.kept) return null;
  return preferences.cloudSyncOff ? null : auth.user.id;
}

/**
 * 앱 시작 때 한 번 불러요 (App.tsx). 돌려주는 함수로 멈춰요.
 * 클라우드가 설정되지 않은 빌드에서는 아무것도 하지 않아요 (SDK도 불러오지 않아요).
 */
export function startCloudSync(store: AppStore): () => void {
  if (!isCloudConfigured()) return () => undefined;
  void initAuth();
  controller = { store, sync: null, userId: null, timer: null, failures: 0, stopCollab: null };
  let lastPrefs = store.getState().preferences;
  let waiting: string | null = null;

  const evaluate = () => {
    if (!controller) return;
    const auth = getAuthState();
    // 고친 항목에 남길 사람 (같이 편집 updatedBy). 동기화를 꺼도 로그인했으면 남겨요.
    store.setActor(auth.status === 'signed-in' ? (auth.user?.id ?? null) : null);
    const wanted = cloudSyncTarget(auth, store.getState().preferences);
    // 접속 표를 기다리는 동안: 아직 시작하지 않았지만 연결되면 올린다고 보여 줘요
    const wait = auth.kept && !store.getState().preferences.cloudSyncOff ? (auth.user?.id ?? null) : null;
    if (wait !== waiting) {
      if (waiting && auth.status === 'signed-out') void clearLinkTokens(store, waiting);
      waiting = wait;
      setStatus({ ...INITIAL_STATUS, ...(wait ? { enabled: true, state: 'offline' as const } : {}) });
    }
    if (wanted === controller.userId) return;
    deactivate({ signOut: true });
    if (!wanted) return;
    controller.userId = wanted;
    void activate(store, wanted);
  };

  const stopNotices = persistNotices(store);
  const unsubscribeAuth = subscribeAuth(evaluate);
  const unsubscribeStore = store.subscribe(() => {
    const prefs = store.getState().preferences;
    if (prefs !== lastPrefs) {
      lastPrefs = prefs;
      evaluate();
    }
    if (controller?.sync && status.issue !== 'account-switch') {
      void refreshPending().then(() => {
        if (status.pending > 0 && status.state !== 'syncing') schedule(2_000); // 고친 뒤 2초 모아서 올려요
      });
    }
  });
  const onOnline = () => {
    if (controller?.sync) void syncNow();
  };
  const onOffline = () => {
    if (controller?.sync) setStatus({ state: 'offline', message: '오프라인이에요. 기기에 저장하고, 연결되면 올릴게요.' });
  };
  const onVisible = () => {
    if (document.visibilityState === 'visible' && controller?.sync) schedule(500);
  };
  window.addEventListener('online', onOnline);
  window.addEventListener('offline', onOffline);
  document.addEventListener('visibilitychange', onVisible);
  const interval = setInterval(() => {
    if (controller?.sync) void syncNow();
  }, 5 * 60_000);
  evaluate();
  if (!controller.userId) void publishDeviceAccess(store, ++accessEpoch); // 로그아웃 상태로 열어도 편집자 여행을 editor로 알아봐요

  return () => {
    stopNotices();
    unsubscribeAuth();
    unsubscribeStore();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
    deactivate();
    store.setActor(null);
    controller = null;
  };
}

/**
 * 같은 항목 충돌에서 사용자가 고른 쪽을 남겨요. 이미 적용된 쪽을 고르면 목록에서만 빠져요.
 * 고친 여행은 rev가 올라가서 다음 동기화 때 서버에도 올라가요.
 */
export function resolveConflict(key: string, choice: 'local' | 'remote'): void {
  const conflict = status.conflicts.find((item) => item.key === key);
  if (!conflict) return;
  setStatus({ conflicts: status.conflicts.filter((item) => item.key !== key) });
  if (!controller || choice === conflict.chosen) return;
  const local = storeLocalTrips(controller.store);
  if (conflict.kind === 'deleted') {
    const keep = choice === 'local' ? conflict.local : conflict.remote;
    if (keep) local.restore(keep as Trip);
    else void local.remove(conflict.tripId);
    return;
  }
  local.update(conflict.tripId, (trip) => applyConflictChoice(trip, conflict, choice));
}

/** 충돌 목록을 비워요 (자동으로 맞춘 결과를 그대로 받아들여요). */
export function dismissConflicts(): void {
  setStatus({ conflicts: [] });
}

/**
 * 다른 계정으로 로그인했을 때의 선택.
 * - 'merge'      : 이 기기의 내 여행을 지금 계정에도 올리고 지금 계정의 기록을 받아 합쳐요.
 *                  이전 계정이 멤버로 참여한 여행(남의 여행)은 올리지 않아요(소유자 결정 2026-11-30).
 *                  그 여행은 기기에 그대로 남고(사본으로 바꾸지 않아요), 지금 계정으로는 고친 내용이 올라가지 않아요.
 *                  이전 계정으로 다시 로그인하면 이어서 같이 써요.
 * - 'local-only' : 클라우드 동기화를 꺼요. 아무것도 옮기거나 지우지 않아요.
 * @returns 합치기에서 뺀 여행 수(heldBack). 아무 일도 하지 않았거나 'local-only'면 null
 */
export async function resolveAccountSwitch(choice: 'merge' | 'local-only'): Promise<{ heldBack: number } | null> {
  const current = controller;
  if (!current?.userId || status.issue !== 'account-switch') return null;
  if (choice === 'local-only') {
    current.store.updatePreferences((prefs) => ({ ...prefs, cloudSyncOff: true }));
    return null;
  }
  const meta = storeSyncMeta(current.store);
  const previous = await meta.get<string>(DEVICE_OWNER_KEY);
  let heldBack = 0;
  if (current.sync && previous) {
    const ids = await current.sync.joinedByAccount(previous);
    await current.sync.holdBack(ids);
    heldBack = ids.length;
  }
  if (controller !== current) return null;
  await meta.set(DEVICE_OWNER_KEY, current.userId);
  setStatus({ issue: null, message: null, state: 'idle', heldBack });
  if (!current.stopCollab) {
    const { getSupabase } = await import('./client');
    await startCollabFor(current, await getSupabase(), current.userId);
  }
  await syncNow();
  return { heldBack };
}
