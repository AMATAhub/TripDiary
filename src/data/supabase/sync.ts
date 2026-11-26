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
 *     - resolveAccountSwitch('local-only')  : 클라우드 동기화를 끄고 아무것도 옮기지 않아요.
 *   어느 경우에도 이전 계정의 기기 기록을 지우지 않고, 묻지 않고 새 계정에 올리지도 않아요.
 *   로그아웃해도 기기 기록은 그대로 남아요(지우려면 설정의 "빈 여행장으로 시작").
 */
import { useSyncExternalStore } from 'react';
import { keepSchedulePlaces, mergeTrips, topFieldsOf } from '@/domain/merge';
import type { MergeConflict, TripTopFields } from '@/domain/merge';
import { type TombstoneKind, applyTombstones, isBuried, isEmptyTombstones, mergeTombstones } from '@/domain/tombstones';
import type { DayNote, Place, Preferences, ScheduleItem, Tombstones, Trip, Visit } from '@/domain/types';
import { getNow } from '@/platform/clock';
import type { AppStore } from '../store';
import { type AuthState, getAuthState, initAuth, subscribeAuth } from './auth';
import { isCloudConfigured } from './config';
import type { PushInput, RemoteTripRecord, RemoteTrips } from './remoteTrips';

// ═════════════════════════════ 순수 규칙 ═════════════════════════════

export interface BaseEntry {
  /** 마지막으로 일치했던 서버 rev */
  remoteRev: number;
  /** 마지막으로 일치했던 여행 (서버가 묘비였으면 null) */
  trip: Trip | null;
}
export type BaseMap = Record<string, BaseEntry>;

export type SyncConflictKind = MergeConflict['kind'] | 'deleted';

export interface SyncConflict {
  /** 화면에서 고를 때 쓰는 고유 키 */
  key: string;
  tripId: string;
  tripName: string;
  kind: SyncConflictKind;
  /** 항목 id (note는 날짜, trip·deleted는 여행 id) */
  id: string;
  /** 이 기기의 값 (삭제됐으면 null). kind=trip이면 목록을 뺀 여행 필드 */
  local: unknown;
  /** 서버(다른 기기)의 값 (삭제됐으면 null) */
  remote: unknown;
  /** 자동으로 먼저 적용해 둔 쪽 */
  chosen: 'local' | 'remote';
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

type TopFields = TripTopFields;

/** 목록·삭제 표식·rev·updatedAt을 뺀 여행 필드 */
const topOf = topFieldsOf;

function conflictKey(tripId: string, kind: SyncConflictKind, id: string): string {
  return `${tripId}:${kind}:${id}`;
}

/**
 * 한 목록을 base와 비교해 3방향으로 합쳐요. 기본 선택(더 나중에 고친 쪽)은 mergeTrips 결과를 따라요.
 */
function threeWay<T extends { updatedAt: string }>(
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
      pick = l && r ? (M.get(key) ?? (l.updatedAt >= r.updatedAt ? l : r)) : existing && isBuried(existing, marks[key]) ? undefined : existing;
      conflicts.push({
        key: conflictKey(trip.id, kind, key),
        tripId: trip.id,
        tripName: trip.name,
        kind,
        id: key,
        local: l ?? null,
        remote: r ?? null,
        chosen: pick === l ? 'local' : 'remote',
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

  // base가 없거나 낡았어도(처음 맞추는 계정·오래 꺼져 있던 기기) 표식보다 예전 항목은 되살리지 않아요.
  const applied = applyTombstones({ places, schedule, visits, notes }, marks);
  // 일정이 가리키는 장소가 한쪽에서 지워졌으면 장소를 되살려요 (일정을 조용히 버리지 않아요).
  // 단, 표식이 있으면 그 일정이 장소를 지운 뒤에 고쳐졌을 때만이에요.
  const kept = keepSchedulePlaces(applied.lists.places, applied.lists.schedule, [local.places, remote.places], applied.tombstones);

  const trip: Trip = {
    ...top,
    places: kept.places,
    schedule: kept.schedule,
    visits: applied.lists.visits,
    notes: applied.lists.notes,
    ...(isEmptyTombstones(kept.tombstones) ? {} : { deleted: kept.tombstones }),
    rev: Math.max(local.rev, remote.rev) + 1,
    updatedAt: local.updatedAt >= remote.updatedAt ? local.updatedAt : remote.updatedAt,
  } as Trip;
  return { trip, conflicts };
}

function deletedConflict(trip: Trip, localDeleted: boolean): SyncConflict {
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

  if (!localChanged && !remoteChanged) return { action: 'none' };

  if (localChanged && !remoteChanged) {
    if (local) return { action: 'push', trip: local, expectedRev: remoteRev, conflicts: [] };
    return remote.deleted ? { action: 'forget' } : { action: 'push-delete', expectedRev: remoteRev };
  }

  if (!localChanged && remoteChanged) {
    if (remote.deleted) return local ? { action: 'pull-delete', record: remote } : { action: 'forget' };
    return { action: 'pull', record: remote, conflicts: [] };
  }

  // 둘 다 바뀌었어요
  if (!local && remote.deleted) return { action: 'forget' };
  if (!local && remote.trip) return { action: 'pull', record: remote, conflicts: [deletedConflict(remote.trip, true)] };
  if (local && remote.deleted) return { action: 'push', trip: local, expectedRev: remote.rev, conflicts: [deletedConflict(local, false)] };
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
}

export interface SyncMeta {
  get<T>(key: string): Promise<T | undefined>;
  set(key: string, value: unknown): Promise<void>;
}

export interface SyncReport {
  pushed: number;
  pulled: number;
  merged: number;
  deleted: number;
  conflicts: SyncConflict[];
  skippedInvalid: number;
}

const baseKey = (userId: string) => `cloud:base:${userId}`;
const syncedKey = (userId: string) => `cloud:last-synced:${userId}`;
export const DEVICE_OWNER_KEY = 'cloud:device-owner';

// ═════════════════════════════ CloudSync ═════════════════════════════

export class CloudSync {
  private base: BaseMap | null = null;
  private running: Promise<SyncReport> | null = null;

  constructor(
    private deps: {
      local: LocalTrips;
      remote: RemoteTrips;
      meta: SyncMeta;
      userId: string;
      now: () => Date;
    },
  ) {}

  private async loadBase(): Promise<BaseMap> {
    if (!this.base) this.base = (await this.deps.meta.get<BaseMap>(baseKey(this.deps.userId))) ?? {};
    return this.base;
  }

  private async saveBase(): Promise<void> {
    if (this.base) await this.deps.meta.set(baseKey(this.deps.userId), this.base);
  }

  /** 아직 서버에 올리지 않은 기기 변경 수 (네트워크 없이 계산해요) */
  async pendingCount(): Promise<number> {
    const base = await this.loadBase();
    const locals = this.deps.local.list().filter((trip) => !trip.isSample);
    const ids = new Set(locals.map((trip) => trip.id));
    let count = 0;
    for (const trip of locals) {
      const entry = base[trip.id];
      if (!entry?.trip || stamp(entry.trip) !== stamp(trip)) count += 1;
    }
    for (const [id, entry] of Object.entries(base)) if (entry.trip && !ids.has(id)) count += 1;
    return count;
  }

  /** 한 번 동기화해요. 동시에 여러 번 불러도 한 번만 돌아요. */
  sync(): Promise<SyncReport> {
    if (!this.running) {
      this.running = this.run().finally(() => {
        this.running = null;
      });
    }
    return this.running;
  }

  private async run(): Promise<SyncReport> {
    const report: SyncReport = { pushed: 0, pulled: 0, merged: 0, deleted: 0, conflicts: [], skippedInvalid: 0 };
    // 올리는 사이에 서버가 또 바뀌면(push 거절) 다시 받아서 한 번 더 맞춰요.
    for (let pass = 0; pass < 3; pass += 1) {
      const retry = await this.pass(report);
      if (!retry) break;
    }
    await this.deps.meta.set(syncedKey(this.deps.userId), this.deps.now().toISOString());
    return report;
  }

  private async pass(report: SyncReport): Promise<boolean> {
    const base = await this.loadBase();
    const remoteList = await this.deps.remote.list();
    const remote = new Map(remoteList.map((record) => [record.id, record] as const));
    const localList = this.deps.local.list();
    const local = new Map(localList.map((trip) => [trip.id, trip] as const));
    const ids = new Set([...local.keys(), ...remote.keys(), ...Object.keys(base)]);

    const toApply: Trip[] = [];
    const afterApply: (() => void)[] = [];
    const pushes: { id: string; input: PushInput; baseTrip: Trip | null; conflicts: SyncConflict[]; merged: boolean }[] = [];
    let retry = false;

    for (const id of ids) {
      const record = remote.get(id);
      if (record?.invalid) report.skippedInvalid += 1;
      const decision = reconcileTrip(base[id], local.get(id), record);
      switch (decision.action) {
        case 'none':
          break;
        case 'forget':
          delete base[id];
          break;
        case 'pull': {
          const trip = decision.record.trip;
          if (!trip) break;
          toApply.push(trip);
          afterApply.push(() => {
            base[id] = { remoteRev: decision.record.rev, trip };
          });
          report.pulled += 1;
          report.conflicts.push(...decision.conflicts);
          break;
        }
        case 'pull-delete': {
          const current = local.get(id);
          if (current && stamp(current) === stamp(this.deps.local.list().find((trip) => trip.id === id))) {
            await this.deps.local.remove(id);
            base[id] = { remoteRev: decision.record.rev, trip: null };
            report.deleted += 1;
          }
          break;
        }
        case 'push':
          pushes.push({ id, input: { id, trip: decision.trip, expectedRev: decision.expectedRev, updatedAt: decision.trip.updatedAt }, baseTrip: decision.trip, conflicts: decision.conflicts, merged: false });
          break;
        case 'push-delete':
          pushes.push({ id, input: { id, trip: null, expectedRev: decision.expectedRev, updatedAt: this.deps.now().toISOString() }, baseTrip: null, conflicts: [], merged: false });
          break;
        case 'merge':
          toApply.push(decision.trip);
          pushes.push({ id, input: { id, trip: decision.trip, expectedRev: decision.expectedRev, updatedAt: decision.trip.updatedAt }, baseTrip: decision.trip, conflicts: decision.conflicts, merged: true });
          break;
      }
    }

    // 받은 것·합친 것을 기기에 써요. 그 사이 사용자가 같은 여행을 고쳤으면 건너뛰어요(다음에 다시 맞춰요).
    if (toApply.length > 0) {
      const fresh = new Map(this.deps.local.list().map((trip) => [trip.id, trip] as const));
      const safe = toApply.filter((trip) => stamp(fresh.get(trip.id)) === stamp(local.get(trip.id)));
      const safeIds = new Set(safe.map((trip) => trip.id));
      if (safe.length > 0) await this.deps.local.apply(safe);
      afterApply.forEach((fn) => fn());
      for (const trip of toApply) {
        if (!safeIds.has(trip.id)) {
          // 적용하지 못한 pull은 base를 되돌려 다음 번에 다시 받게 해요
          const entry = base[trip.id];
          if (entry?.trip === trip) delete base[trip.id];
          retry = true;
        }
      }
      for (let index = pushes.length - 1; index >= 0; index -= 1) {
        const push = pushes[index];
        if (push?.merged && !safeIds.has(push.id)) pushes.splice(index, 1);
      }
    }

    for (const push of pushes) {
      const result = await this.deps.remote.push(push.input);
      if (result.ok) {
        base[push.id] = { remoteRev: result.rev, trip: push.baseTrip };
        if (push.merged) report.merged += 1;
        else if (push.baseTrip) report.pushed += 1;
        else report.deleted += 1;
        report.conflicts.push(...push.conflicts);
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
      return value ? { ...trip, ...(value as Partial<Trip>), places: trip.places, schedule: trip.schedule, visits: trip.visits, notes: trip.notes, deleted: trip.deleted } : trip;
    case 'place':
      return { ...trip, places: replace(trip.places, (item) => item.id) };
    case 'schedule':
      return { ...trip, schedule: replace(trip.schedule, (item) => item.id) };
    case 'visit':
      return { ...trip, visits: replace(trip.visits, (item) => item.id) };
    case 'note':
      return { ...trip, notes: replace(trip.notes, (item) => item.date) };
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
}

const INITIAL_STATUS: CloudStatus = { enabled: false, state: 'idle', lastSyncedAt: null, pending: 0, conflicts: [], issue: null, message: null };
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
}

let controller: Controller | null = null;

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

/** 지금 바로 동기화해요. 꺼져 있거나 오프라인이면 아무것도 하지 않아요. */
export async function syncNow(): Promise<void> {
  const current = controller;
  if (!current?.sync || status.issue === 'account-switch') return;
  if (isOffline()) {
    setStatus({ state: 'offline', message: '오프라인이에요. 기기에 저장하고, 연결되면 올릴게요.' });
    return;
  }
  setStatus({ state: 'syncing', message: null });
  try {
    const report = await current.sync.sync();
    if (controller !== current) return;
    current.failures = 0;
    const known = new Set(status.conflicts.map((conflict) => conflict.key));
    const conflicts = [...status.conflicts, ...report.conflicts.filter((conflict) => !known.has(conflict.key))];
    setStatus({
      state: 'idle',
      lastSyncedAt: getNow().toISOString(),
      conflicts,
      issue: report.skippedInvalid > 0 ? 'invalid-remote' : null,
      message: report.skippedInvalid > 0 ? `클라우드의 여행 ${report.skippedInvalid}개를 읽지 못해 그대로 뒀어요. 기기 기록은 그대로예요.` : null,
    });
  } catch (error) {
    if (controller !== current) return;
    current.failures += 1;
    const authError = typeof error === 'object' && error !== null && 'code' in error && /^(PGRST301|28000|401)$/.test(String((error as { code: unknown }).code));
    setStatus({
      state: isOffline() ? 'offline' : 'error',
      issue: authError ? 'auth' : 'server',
      message: isOffline()
        ? '오프라인이에요. 기기에 저장하고, 연결되면 올릴게요.'
        : authError
          ? '로그인이 만료됐어요. 다시 로그인하면 이어서 올릴게요. 기기 기록은 그대로예요.'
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
  controller.sync = new CloudSync({ local: storeLocalTrips(store), remote: new SupabaseRemoteTrips(client, userId), meta, userId, now: getNow });
  const lastSyncedAt = (await meta.get<string>(syncedKey(userId))) ?? null;
  if (owner && owner !== userId) {
    setStatus({
      enabled: true,
      state: 'error',
      lastSyncedAt,
      issue: 'account-switch',
      message: '이 기기의 기록은 다른 계정과 동기화했었어요. 이 계정에도 올릴지 골라 주세요. 아무것도 지우지 않았어요.',
    });
    await refreshPending();
    return;
  }
  if (!owner) await meta.set(DEVICE_OWNER_KEY, userId);
  setStatus({ enabled: true, lastSyncedAt, issue: null, message: null });
  await syncNow();
}

function deactivate(): void {
  if (controller?.timer) clearTimeout(controller.timer);
  if (controller) {
    controller.sync = null;
    controller.userId = null;
    controller.timer = null;
  }
  setStatus({ ...INITIAL_STATUS });
}

/**
 * 지금 동기화할 계정 id. 로그인했고 이 기기에서 동기화를 직접 끄지 않았으면 그 계정이에요.
 * 로그인하면 따로 켜지 않아도 바로 받아 오고(pull), 이후 고친 것은 저절로 올려요.
 */
export function cloudSyncTarget(auth: AuthState, preferences: Preferences): string | null {
  if (auth.status !== 'signed-in' || !auth.user) return null;
  return preferences.cloudSyncOff ? null : auth.user.id;
}

/**
 * 앱 시작 때 한 번 불러요 (App.tsx). 돌려주는 함수로 멈춰요.
 * 클라우드가 설정되지 않은 빌드에서는 아무것도 하지 않아요 (SDK도 불러오지 않아요).
 */
export function startCloudSync(store: AppStore): () => void {
  if (!isCloudConfigured()) return () => undefined;
  void initAuth();
  controller = { store, sync: null, userId: null, timer: null, failures: 0 };
  let lastPrefs = store.getState().preferences;

  const evaluate = () => {
    if (!controller) return;
    const auth = getAuthState();
    const wanted = cloudSyncTarget(auth, store.getState().preferences);
    if (wanted === controller.userId) return;
    deactivate();
    if (!wanted) return;
    controller.userId = wanted;
    void activate(store, wanted);
  };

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

  return () => {
    unsubscribeAuth();
    unsubscribeStore();
    window.removeEventListener('online', onOnline);
    window.removeEventListener('offline', onOffline);
    document.removeEventListener('visibilitychange', onVisible);
    clearInterval(interval);
    deactivate();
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
 * - 'merge'      : 이 기기의 기록을 지금 계정에도 올리고 지금 계정의 기록을 받아 합쳐요.
 * - 'local-only' : 클라우드 동기화를 꺼요. 아무것도 옮기거나 지우지 않아요.
 */
export async function resolveAccountSwitch(choice: 'merge' | 'local-only'): Promise<void> {
  const current = controller;
  if (!current?.userId || status.issue !== 'account-switch') return;
  if (choice === 'local-only') {
    current.store.updatePreferences((prefs) => ({ ...prefs, cloudSyncOff: true }));
    return;
  }
  await storeSyncMeta(current.store).set(DEVICE_OWNER_KEY, current.userId);
  setStatus({ issue: null, message: null, state: 'idle' });
  await syncNow();
}
