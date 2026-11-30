/**
 * 삭제 표식(tombstone) — 지운 항목이 합치기(탭·기기 동기화)에서 되살아나지 않게 해요. 순수 함수만.
 *
 * 모양: `trip.deleted = { places: {id: 지운 시각}, schedule: {…}, visits: {…}, notes: {날짜: …}, expenses: {…}, packing: {…} }` (없으면 빈 표식)
 *
 * 규칙
 * - 저장할 때(store.putTrip) 이전 여행에 있던 항목이 새 여행에 없으면 그 시각으로 표식을 남겨요.
 *   그래서 화면의 모든 삭제(장소·일정·방문 기록·하루 메모, 장소를 지울 때 함께 지워지는 일정)가 따로 신경 쓰지 않아도 기록돼요.
 * - 표식이 있는 항목이 다시 들어오면(되돌리기·충돌에서 "되살리기") 표식을 지우고 항목의 updatedAt을 지금으로 올려요.
 *   → 아직 표식을 가진 다른 탭·기기와 합쳐도 "지운 뒤 다시 고친 것"으로 남아요.
 * - 합칠 때: 표식은 양쪽 합집합(같은 id면 더 나중 시각). 항목은 updatedAt이 표식보다 **나중일 때만** 남아요
 *   (지운 뒤 고침 → 남음, 고친 뒤 지움 → 지워짐, 같은 시각 → 지워짐).
 * - 90일이 지난 표식과, 종류별 2000개를 넘는 오래된 표식은 저장할 때 정리해요(크기 제한).
 *   그보다 오래 꺼져 있던 기기의 낡은 사본과 합치면 지운 항목이 돌아올 수 있어요(알려진 한계).
 */
import { LIMITS, type DayNote, type Expense, type PackingItem, type Place, type ScheduleItem, type Tombstones, type Trip, type Visit } from './types';

export const TOMBSTONE_TTL_DAYS = 90;
const DAY_MS = 86_400_000;

export type TombstoneKind = keyof Tombstones;
export const TOMBSTONE_KINDS: readonly TombstoneKind[] = ['places', 'schedule', 'visits', 'notes', 'expenses', 'packing'];

/** 준비물처럼 updatedAt이 없는 옛 항목은 가장 오래된 값으로 봐요 */
type Stamped = { updatedAt?: string };

export function emptyTombstones(): Tombstones {
  return { places: {}, schedule: {}, visits: {}, notes: {}, expenses: {}, packing: {} };
}

/** 여행의 표식 (없으면 빈 표식). 돌려받은 값은 고쳐도 원본에 영향이 없어요. */
export function tombstonesOf(trip: Pick<Trip, 'deleted'>): Tombstones {
  const source = trip.deleted;
  return {
    places: { ...(source?.places ?? {}) },
    schedule: { ...(source?.schedule ?? {}) },
    visits: { ...(source?.visits ?? {}) },
    notes: { ...(source?.notes ?? {}) },
    expenses: { ...(source?.expenses ?? {}) },
    packing: { ...(source?.packing ?? {}) },
  };
}

export function isEmptyTombstones(value: Tombstones | undefined): boolean {
  return !value || TOMBSTONE_KINDS.every((kind) => Object.keys(value[kind]).length === 0);
}

/** 항목이 표식에 묻혔는지: 표식이 있고 항목이 그보다 나중에 고쳐지지 않았으면 true */
export function isBuried(item: Stamped, deletedAt: string | undefined): boolean {
  return deletedAt !== undefined && (item.updatedAt ?? '') <= deletedAt;
}

const keyOfPlace = (item: Place) => item.id;
const keyOfItem = (item: ScheduleItem) => item.id;
const keyOfVisit = (item: Visit) => item.id;
const keyOfNote = (item: DayNote) => item.date;
const keyOfExpense = (item: Expense) => item.id;
const keyOfPacking = (item: PackingItem) => item.id;

interface Lists {
  places: Place[];
  schedule: ScheduleItem[];
  visits: Visit[];
  notes: DayNote[];
  expenses: Expense[];
  packing: PackingItem[];
}

const KEY_OF: { [K in TombstoneKind]: (item: Lists[K][number]) => string } = {
  places: keyOfPlace,
  schedule: keyOfItem,
  visits: keyOfVisit,
  notes: keyOfNote,
  expenses: keyOfExpense,
  packing: keyOfPacking,
};

/** 표식보다 확실히 나중인 시각: 보통은 지금, 시계가 같거나 뒤로 가 있으면 표식 + 1ms */
export function laterThan(at: string, nowIso: string): string {
  if (nowIso > at) return nowIso;
  const ms = Date.parse(at);
  return Number.isFinite(ms) ? new Date(ms + 1).toISOString() : nowIso;
}

/** 두 표식을 합쳐요 (같은 키면 더 나중 시각). */
export function mergeTombstones(a: Tombstones | undefined, b: Tombstones | undefined): Tombstones {
  const out = emptyTombstones();
  for (const kind of TOMBSTONE_KINDS) {
    const target = out[kind];
    for (const source of [a?.[kind], b?.[kind]]) {
      if (!source) continue;
      for (const [key, at] of Object.entries(source)) {
        const current = target[key];
        if (current === undefined || at > current) target[key] = at;
      }
    }
  }
  return out;
}

/** 오래된 표식을 정리해요: 90일이 지난 것, 그리고 종류별 상한을 넘는 가장 오래된 것. */
export function pruneTombstones(value: Tombstones, nowIso: string, ttlDays = TOMBSTONE_TTL_DAYS): Tombstones {
  const nowMs = Date.parse(nowIso);
  const cutoff = Number.isFinite(nowMs) ? new Date(nowMs - ttlDays * DAY_MS).toISOString() : '';
  const out = emptyTombstones();
  for (const kind of TOMBSTONE_KINDS) {
    const kept = Object.entries(value[kind])
      .filter(([, at]) => at >= cutoff)
      .sort((x, y) => (x[1] < y[1] ? 1 : x[1] > y[1] ? -1 : 0))
      .slice(0, LIMITS.maxTombstonesPerKind);
    out[kind] = Object.fromEntries(kept);
  }
  return out;
}

/** 표식에 묻힌 항목을 빼요. 남은 항목과 같은 키의 표식은 쓸모가 없어 지워요(크기를 줄여요). */
export function applyTombstones(lists: Pick<Trip, 'places' | 'schedule' | 'visits' | 'notes'> & { expenses?: readonly Expense[]; packing?: readonly PackingItem[] }, tombstones: Tombstones): { lists: Lists; tombstones: Tombstones } {
  const next = emptyTombstones();
  const keep = <K extends TombstoneKind>(kind: K): Lists[K] => {
    const keyOf = KEY_OF[kind] as (item: Lists[K][number]) => string;
    const marks = tombstones[kind];
    const survivors = ((lists[kind] ?? []) as Lists[K][number][]).filter((item) => !isBuried(item, marks[keyOf(item)]));
    const alive = new Set(survivors.map((item) => keyOf(item)));
    for (const [key, at] of Object.entries(marks)) if (!alive.has(key)) (next[kind] as Record<string, string>)[key] = at;
    return survivors as Lists[K];
  };
  const places = keep('places');
  const schedule = keep('schedule');
  const visits = keep('visits');
  const notes = keep('notes');
  const expenses = keep('expenses');
  const packing = keep('packing');
  return { lists: { places, schedule, visits, notes, expenses, packing }, tombstones: next };
}

/**
 * 저장 직전에 부르는 함수: before → after 사이에 없어진 항목은 표식을 남기고,
 * 다시 들어온 항목은 표식을 지우고 updatedAt을 지금으로 올려요. 오래된 표식은 정리해요.
 * 항목을 빼거나 더하지는 않아요(after의 목록 그대로, 되살린 항목의 updatedAt만 바뀌어요).
 */
export function recordDeletions(before: Trip | undefined, after: Trip, nowIso: string): Trip {
  const marks = tombstonesOf(after);
  // after에 담겨 온 표식보다 before의 표식이 더 최신일 수 있어요(오래된 복사본으로 저장할 때).
  const merged = before ? mergeTombstones(tombstonesOf(before), marks) : marks;
  // 저장 전 값은 아직 검증 전이라(화면·디버그·E2E가 목록을 빼고 넘길 수 있어요) 배열이 아니면 건드리지 않고
  // 그대로 넘겨요 → 뒤의 tripSchema가 기본값을 넣거나 거절해요.
  if (before) {
    for (const kind of TOMBSTONE_KINDS) {
      const now = rawKeys(after[kind], kind);
      const was = rawKeys(before[kind], kind);
      if (!now || !was) continue;
      for (const key of was) if (!now.has(key)) merged[kind][key] = nowIso;
    }
  }
  const revived: Partial<Record<TombstoneKind, unknown[]>> = {};
  for (const kind of TOMBSTONE_KINDS) {
    const list: unknown = after[kind];
    if (!Array.isArray(list)) continue;
    let changed = false;
    const out = list.map((item: unknown) => {
      const key = rawKey(item, kind);
      const at = key === undefined ? undefined : merged[kind][key];
      if (key === undefined || at === undefined) return item;
      delete merged[kind][key];
      const updatedAt = (item as { updatedAt?: unknown }).updatedAt;
      if (typeof updatedAt === 'string' && updatedAt > at) return item;
      changed = true;
      return { ...(item as object), updatedAt: laterThan(at, nowIso) };
    });
    if (changed) revived[kind] = out;
  }
  const pruned = pruneTombstones(merged, nowIso);
  const { deleted: _drop, ...rest } = after;
  void _drop;
  return { ...rest, ...(revived as Partial<Lists>), ...(isEmptyTombstones(pruned) ? {} : { deleted: pruned }) };
}

/** 검증 전 항목의 키 (메모는 date, 나머지는 id). 읽을 수 없으면 undefined */
function rawKey(item: unknown, kind: TombstoneKind): string | undefined {
  if (!item || typeof item !== 'object') return undefined;
  const value = (item as Record<string, unknown>)[kind === 'notes' ? 'date' : 'id'];
  return typeof value === 'string' && value.length > 0 ? value : undefined;
}

function rawKeys(list: unknown, kind: TombstoneKind): Set<string> | null {
  if (!Array.isArray(list)) return null;
  const out = new Set<string>();
  for (const item of list) {
    const key = rawKey(item, kind);
    if (key !== undefined) out.add(key);
  }
  return out;
}
