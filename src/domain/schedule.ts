/**
 * 일정 배치·충돌 검사·순서 바꾸기. 전부 React 없는 순수 함수예요.
 *
 * 원칙 — "모르는 건 모른다고 말하는 일정"
 * - 사용자가 정한 시각(고정 일정, 장소의 예약 날짜·시각)은 절대 옮기지 않아요.
 * - 고정하지 않은 일정도 바뀌면 바뀐 목록(diff / changed)을 돌려줘서 화면이 알리고 되돌릴 수 있게 해요.
 * - 넣지 못한 장소는 조용히 버리지 않고 이유와 함께 `unplaced`로 돌려줘요.
 * - 일정은 날짜를 넘기지 않아요. 끝나는 시각은 그날 23:59까지예요.
 * - 날짜는 여행지 현지 `YYYY-MM-DD`, 시각은 `HH:mm`. 타임스탬프에서 날짜를 계산하지 않아요
 *   (현재 시각 → 현지 날짜는 `zonedNow` 한 곳만).
 */
import { type LocalDate, eachDate, formatMonthDay, isValidDate, isValidTime, minutesToTime, timeToMinutes, zonedNow } from './date';
import { type LatLng, estimateTravelMinutes, hasCoords, travelModeEstimates } from './geo';
import { type Place, type ScheduleItem, type Trip, newId } from './types';

// ───────────────────────── 상수 ─────────────────────────

/** 시각 격자(분) */
export const GRID_MINUTES = 15;
/** 하루에 추천으로 넣는 최대 장소 수 (고정 일정 포함) */
export const DAILY_CAP = 5;
/** 맨 앞에 끼워 넣을 때 앞당겨 시작하는 한계(분) = 08:00 */
const EARLY_START = 8 * 60;
/** 일정이 끝날 수 있는 가장 늦은 시각(분) = 23:59. 일정은 날짜를 넘기지 않아요. */
export const LAST_MINUTE = 23 * 60 + 59;
/** 새 날을 여는 비용(분 환산). 이보다 가까운 곳은 같은 날로 모아요. */
const NEW_DAY_COST = 30;
/** 하루에 장소가 쌓일수록 커지는 비용 (load² × 계수) */
const LOAD_COST = 3;

// ───────────────────────── 작은 도우미 ─────────────────────────

/** 받침 유무로 조사를 골라요. 한글이 아니면 "을(를)" 식으로 둘 다 적어요. */
export function josa(word: string, pair: '이/가' | '을/를' | '은/는' | '와/과' | '으로/로'): string {
  const forms: Record<typeof pair, [string, string]> = { '이/가': ['이', '가'], '을/를': ['을', '를'], '은/는': ['은', '는'], '와/과': ['과', '와'], '으로/로': ['으로', '로'] };
  const [withBatchim, without] = forms[pair];
  const last = word.trim().slice(-1);
  const code = last.charCodeAt(0) - 0xac00;
  if (!last || code < 0 || code > 11171) return `${word}${withBatchim}(${without})`;
  const batchim = code % 28;
  if (pair === '으로/로') return `${word}${batchim === 0 || batchim === 8 ? without : withBatchim}`;
  return `${word}${batchim === 0 ? without : withBatchim}`;
}

const toMin = (time: string) => timeToMinutes(time);
const ceilGrid = (minutes: number) => Math.ceil(minutes / GRID_MINUTES) * GRID_MINUTES;
const floorGrid = (minutes: number) => Math.floor(minutes / GRID_MINUTES) * GRID_MINUTES;

export interface MinuteRange {
  start: number;
  end: number;
}

/**
 * 추천이 빈 일정을 놓는 기본 시간 범위(분): 09:00–21:00.
 * 여행마다 정하던 "하루 시작·마무리"는 없앴어요(소유자 결정 2026-12-10). 저장된 dayStart·dayEnd 값은 옛 버전 호환으로 남지만 쓰지 않아요.
 * 사용자가 직접 정한 시각은 이 범위 밖이어도 그대로 두고, 경고도 띄우지 않아요.
 */
export const DEFAULT_DAY_WINDOW: MinuteRange = { start: 9 * 60, end: 21 * 60 };

export function dayWindow(): MinuteRange {
  return { ...DEFAULT_DAY_WINDOW };
}

/** 영업시간(분). 정보가 없으면 null. 자정을 넘겨 닫으면 그날 23:59까지로 봐요. */
export function openingWindow(place: Pick<Place, 'openTime' | 'closeTime'> | undefined): MinuteRange | null {
  if (!place?.openTime || !place.closeTime) return null;
  const start = toMin(place.openTime);
  let end = toMin(place.closeTime);
  if (end <= start) end = LAST_MINUTE;
  return { start, end };
}

/**
 * 두 장소 사이 추정 이동 시간(분). 같은 장소면 0.
 * 추정할 수 없으면(좌표가 없거나 너무 멀어요) `null` — 시간을 지어내지 않아요 (PRD AC-ID3-1).
 */
export function travelBetween(from: Place | undefined, to: Place | undefined): number | null {
  if (!from || !to) return 0;
  if (from.id === to.id) return 0;
  return estimateTravelMinutes(hasCoords(from) ? from : undefined, hasCoords(to) ? to : undefined);
}

/** 시각을 정할 때 쓰는 이동 시간: 모르는 이동은 0분으로 두고(앞 일정 바로 뒤), 화면이 "이동시간 확인 필요"로 알려요. */
function travelForTiming(from: Place | undefined, to: Place | undefined): number {
  return travelBetween(from, to) ?? 0;
}

/** 모르는 이동의 배치 비용: 좌표가 없으면 보통 거리처럼(20분), 너무 멀면 다른 날로 가도록 크게(240분) */
const UNKNOWN_TRAVEL_COST = 20;
const FAR_TRAVEL_COST = 240;
function travelCost(from: Place | undefined, to: Place | undefined): number {
  const minutes = travelBetween(from, to);
  if (minutes !== null) return minutes;
  return hasCoords(from) && hasCoords(to) ? FAR_TRAVEL_COST : UNKNOWN_TRAVEL_COST;
}

/** 영업시간을 믿을 수 없는 장소: 영업시간이 없거나 확인 안 됨 (숙소는 영업시간을 따지지 않아요). PRD AC-ID3-2 */
export function hoursUnconfirmed(place: Pick<Place, 'openTime' | 'closeTime' | 'hoursVerified' | 'category'> | undefined): boolean {
  if (!place || place.category === '숙소') return false;
  return !place.openTime || !place.closeTime || !place.hoursVerified;
}

function itemDuration(item: ScheduleItem): number {
  return Math.max(0, toMin(item.end) - toMin(item.start));
}

function byTime(a: ScheduleItem, b: ScheduleItem): number {
  if (a.date !== b.date) return a.date < b.date ? -1 : 1;
  if (a.start !== b.start) return a.start < b.start ? -1 : 1;
  if (a.end !== b.end) return a.end < b.end ? -1 : 1;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

export function sortItems(items: readonly ScheduleItem[]): ScheduleItem[] {
  return [...items].sort(byTime);
}

function placeMap(trip: Trip): Map<string, Place> {
  return new Map(trip.places.map((place) => [place.id, place]));
}

function sameSlot(a: ScheduleItem, b: ScheduleItem): boolean {
  return a.date === b.date && a.start === b.start && a.end === b.end;
}

/** 여행지 현지 기준 오늘과 지금(분). 여행 기간 밖이면 null (지난 날 제외 규칙을 쓰지 않아요). */
function nowInTrip(trip: Trip, now: Date | undefined): { date: LocalDate; minutes: number } | null {
  if (!now) return null;
  const zoned = zonedNow(now, trip.timezone);
  if (zoned.date < trip.startDate || zoned.date > trip.endDate) return null;
  return { date: zoned.date, minutes: toMin(zoned.time) };
}

/** 예약 시각이 있으면 예약 그대로(고정) 일정, 없으면 null */
export function reservationOf(place: Place): { date?: LocalDate; time?: string } | null {
  if (!place.reservedDate && !place.reservedTime) return null;
  return { date: place.reservedDate, time: place.reservedTime };
}

// ───────────────────────── 추천 일정 ─────────────────────────

export type UnplacedReason =
  | 'too-long-for-day'
  | 'hours-too-short'
  | 'reservation-outside-trip'
  | 'reservation-time-outside-day'
  | 'no-days-left'
  | 'days-full'
  | 'no-gap';

export interface UnplacedPlace {
  placeId: string;
  reason: UnplacedReason;
  message: string;
}

export interface ScheduleDiff {
  /** 새로 생긴 일정 */
  added: ScheduleItem[];
  /** 날짜·시각이 바뀐 기존 일정 (고정하지 않은 일정만) */
  moved: { before: ScheduleItem; after: ScheduleItem }[];
  /** 없어지는 기존 일정 (넣을 자리가 없거나 같은 장소가 두 번 있던 것) */
  removed: ScheduleItem[];
  /** 그대로인 일정 (고정·예약·지난 일정 포함) */
  unchanged: ScheduleItem[];
}

export interface AutoScheduleResult {
  schedule: ScheduleItem[];
  unplaced: UnplacedPlace[];
  diff: ScheduleDiff;
  /** 화면 요약용 숫자 */
  summary: { added: number; moved: number; removed: number; unchanged: number; unplaced: number; kept: number };
  /** 바뀌는 것이 하나도 없으면 true */
  noChange: boolean;
}

export interface AutoScheduleOptions {
  /** 새 일정 id (테스트에서 고정값을 넣어요) */
  makeId?: () => string;
  /** 새로 만들거나 바뀐 일정의 updatedAt. 없으면 now 또는 여행의 updatedAt */
  stamp?: string;
  /** 하루 최대 장소 수 */
  dailyCap?: number;
}

interface Entry {
  key: string;
  place: Place | undefined;
  stay: number;
  /** 옮길 수 없는 일정 (고정·예약·지난 일정·장소 없는 일정) */
  anchor: ScheduleItem | null;
  /** 예약 시각만 정해진 장소: 이 시각에 시작해야 해요 */
  pinStart?: number;
  /** 사용자가 직접 입력한 이동 시간 */
  userTravel?: number;
}

interface Timed {
  entry: Entry;
  start: number;
  end: number;
  /** 시각에 쓴 이동 시간(모르면 0) */
  travel: number;
  /** 배치 비용으로 쓰는 이동 시간 (모르는 이동도 값을 둬서 먼 곳이 같은 날에 모이지 않게) */
  cost: number;
}

/**
 * 하루의 장소 순서대로 시각을 매겨요. 들어가지 않으면 null.
 * 고정(anchor)은 그대로 두고, 나머지는 앞 일정 끝 + 이동 시간 뒤 15분 격자에 놓아요.
 */
function timeDay(entries: readonly Entry[], window: MinuteRange, earliest: number): Timed[] | null {
  const out: Timed[] = [];
  let prev: Timed | null = null;
  for (const entry of entries) {
    const travel = prev ? (entry.userTravel ?? travelForTiming(prev.entry.place, entry.place)) : 0;
    const cost = prev ? (entry.userTravel ?? travelCost(prev.entry.place, entry.place)) : 0;
    if (entry.anchor) {
      const start = toMin(entry.anchor.start);
      const end = toMin(entry.anchor.end);
      // 옮길 수 있는 일정이 고정 일정과 겹치거나 이동 시간이 모자라면 이 순서는 안 돼요.
      if (prev && !prev.entry.anchor && prev.end + travel > start) return null;
      const timed: Timed = { entry, start, end, travel, cost };
      out.push(timed);
      prev = prev && prev.end > end ? prev : timed;
      continue;
    }
    const hours = openingWindow(entry.place);
    const from = prev ? prev.end + travel : earliest;
    let start: number;
    if (entry.pinStart !== undefined) {
      start = entry.pinStart;
      if (start < from) return null;
    } else {
      start = ceilGrid(Math.max(from, window.start, earliest, hours?.start ?? 0));
    }
    const end = start + entry.stay;
    if (end > window.end || end > LAST_MINUTE) return null;
    if (hours && (start < hours.start || end > hours.end)) return null;
    const timed: Timed = { entry, start, end, travel, cost };
    out.push(timed);
    prev = timed;
  }
  return out;
}

const totalTravel = (timed: readonly Timed[]) => timed.reduce((sum, item) => sum + item.cost, 0);

/**
 * 추천 일정.
 * - 고정 일정, 직접 시각을 정한 일정(timeSource 'user'), 예약 날짜·시각이 정해진 장소, (여행 중이면) 이미 지난 일정은 그대로 둬요.
 * - 나머지는 우선순위(1 먼저) 순서로, 같은 날 가까운 곳끼리 모이도록 넣어요.
 *   각 장소를 모든 날·모든 순서 자리에 넣어 보고 "늘어나는 이동 시간 + 새 날을 여는 비용 + 하루 부담"이 가장 작은 곳을 골라요.
 * - 하루 활동 시간, 영업시간, 추정 이동 시간, 15분 격자, 하루 최대 장소 수를 지켜요.
 * - 넣지 못한 장소는 unplaced로, 바뀌는 기존 일정은 diff로 알려 줘요.
 */
export function autoSchedule(trip: Trip, now?: Date, options: AutoScheduleOptions = {}): AutoScheduleResult {
  const makeId = options.makeId ?? (() => newId('si'));
  const stamp = options.stamp ?? now?.toISOString() ?? trip.updatedAt;
  const cap = options.dailyCap ?? DAILY_CAP;
  const window = dayWindow();
  const places = placeMap(trip);
  const today = nowInTrip(trip, now);
  const days = eachDate(trip.startDate, trip.endDate);

  const isPast = (item: ScheduleItem) =>
    !!today && (item.date < today.date || (item.date === today.date && toMin(item.end) <= today.minutes));

  // 1) 그대로 둘 일정
  const anchors: ScheduleItem[] = [];
  const movable: ScheduleItem[] = [];
  for (const item of trip.schedule) {
    // 사용자가 직접 시각을 정한 일정(timeSource 'user')도 고정처럼 옮기지 않아요 (PRD AC-ID3-4)
    if (item.fixed || item.timeSource === 'user' || !places.has(item.placeId) || isPast(item)) anchors.push(item);
    else movable.push(item);
  }
  const anchoredPlaceIds = new Set(anchors.map((item) => item.placeId));
  const added: ScheduleItem[] = [];
  const unplaced: UnplacedPlace[] = [];
  const newSchedule: ScheduleItem[] = [...anchors];
  const usedIds = new Set<string>();
  const reuseIdFor = (placeId: string): ScheduleItem | undefined => {
    const candidates = sortItems(movable.filter((item) => item.placeId === placeId && !usedIds.has(item.id)));
    const first = candidates[0];
    if (first) usedIds.add(first.id);
    return first;
  };
  const nameOf = (place: Place) => place.name;

  // 2) 예약 날짜·시각이 모두 있는 장소는 그 시각 그대로 고정 일정으로 넣어요.
  const queue: Place[] = [];
  for (const place of trip.places) {
    if (anchoredPlaceIds.has(place.id)) continue;
    const reservation = reservationOf(place);
    if (reservation?.date && (reservation.date < trip.startDate || reservation.date > trip.endDate)) {
      unplaced.push({
        placeId: place.id,
        reason: 'reservation-outside-trip',
        message: `${nameOf(place)} 예약 날짜(${formatMonthDay(reservation.date)})가 여행 기간 밖이에요. 예약 날짜나 여행 기간을 확인해 주세요.`,
      });
      continue;
    }
    if (reservation?.date && reservation.time) {
      const start = toMin(reservation.time);
      const end = Math.min(LAST_MINUTE, start + place.stayMinutes);
      const previous = reuseIdFor(place.id);
      const item: ScheduleItem = {
        id: previous?.id ?? makeId(),
        placeId: place.id,
        date: reservation.date,
        start: reservation.time,
        end: minutesToTime(end),
        fixed: true,
        travelMinutes: previous?.travelSource === 'user' ? previous.travelMinutes : 0,
        travelSource: previous?.travelSource === 'user' ? 'user' : 'estimated',
        updatedAt: stamp,
      };
      newSchedule.push(item);
      anchoredPlaceIds.add(place.id);
      continue;
    }
    queue.push(place);
  }

  // 3) 날짜별 순서(장소 단위). 고정 일정은 시각 순서대로 자리를 잡고 있어요.
  const dayEntries = new Map<LocalDate, Entry[]>();
  for (const day of days) {
    const items = sortItems(newSchedule.filter((item) => item.date === day));
    dayEntries.set(
      day,
      items.map((item) => ({ key: item.id, place: places.get(item.placeId), stay: itemDuration(item), anchor: item })),
    );
  }
  const earliestFor = (day: LocalDate) => (today && day === today.date ? Math.max(window.start, ceilGrid(today.minutes)) : window.start);
  const openDays = days.filter((day) => !today || day >= today.date);

  // 4) 우선순위 순서(같으면 담은 순서)
  const order = new Map(trip.places.map((place, index) => [place.id, index]));
  queue.sort((a, b) => a.priority - b.priority || (order.get(a.id) ?? 0) - (order.get(b.id) ?? 0));

  for (const place of queue) {
    const previous = movable.find((item) => item.placeId === place.id && item.travelSource === 'user');
    const reservation = reservationOf(place);
    const entry: Entry = {
      key: `place:${place.id}`,
      place,
      stay: place.stayMinutes,
      anchor: null,
      pinStart: reservation?.time ? toMin(reservation.time) : undefined,
      userTravel: previous ? previous.travelMinutes : undefined,
    };
    const candidateDays = reservation?.date ? openDays.filter((day) => day === reservation.date) : openDays;
    let best: { day: LocalDate; entries: Entry[]; cost: number } | null = null;
    let fullDays = 0;
    for (const [dayIndex, day] of candidateDays.entries()) {
      const current = dayEntries.get(day) ?? [];
      if (current.length >= cap) {
        fullDays += 1;
        continue;
      }
      const earliest = earliestFor(day);
      const before = timeDay(current, window, earliest);
      const baseTravel = before ? totalTravel(before) : 0;
      for (let position = 0; position <= current.length; position += 1) {
        const trial = [...current.slice(0, position), entry, ...current.slice(position)];
        const timed = timeDay(trial, window, earliest);
        if (!timed) continue;
        const load = current.length;
        const cost = totalTravel(timed) - baseTravel + (current.length === 0 ? NEW_DAY_COST : 0) + LOAD_COST * load * load + dayIndex * 0.01;
        if (!best || cost < best.cost) best = { day, entries: trial, cost };
      }
    }
    if (best) {
      dayEntries.set(best.day, best.entries);
      continue;
    }
    unplaced.push({ placeId: place.id, ...unplacedReason(place, window, candidateDays.length, fullDays, reservation, !!today) });
  }

  // 5) 날짜별로 시각을 매겨 일정으로 만들어요.
  for (const day of days) {
    const entries = dayEntries.get(day) ?? [];
    const timed = timeDay(entries, window, earliestFor(day));
    if (!timed) continue; // 고정 일정끼리만 있는 날 (옮길 것이 없어요)
    for (const slot of timed) {
      if (slot.entry.anchor || !slot.entry.place) continue;
      const place = slot.entry.place;
      const previous = reuseIdFor(place.id);
      const userTravel = slot.entry.userTravel !== undefined;
      const item: ScheduleItem = {
        id: previous?.id ?? makeId(),
        placeId: place.id,
        date: day,
        start: minutesToTime(slot.start),
        end: minutesToTime(slot.end),
        fixed: false,
        travelMinutes: userTravel ? (slot.entry.userTravel ?? 0) : slot.travel,
        travelSource: userTravel ? 'user' : 'estimated',
        updatedAt: stamp,
      };
      newSchedule.push(item);
    }
  }

  // 6) 바뀐 점 정리
  const beforeById = new Map(trip.schedule.map((item) => [item.id, item]));
  const afterIds = new Set(newSchedule.map((item) => item.id));
  const moved: ScheduleDiff['moved'] = [];
  const unchanged: ScheduleItem[] = [];
  const finalSchedule = newSchedule.map((item) => {
    const before = beforeById.get(item.id);
    if (!before) {
      added.push(item);
      return item;
    }
    if (sameSlot(before, item) && before.fixed === item.fixed && before.travelMinutes === item.travelMinutes && before.travelSource === item.travelSource) {
      unchanged.push(before);
      return before; // updatedAt도 그대로
    }
    if (sameSlot(before, item)) {
      // 이동 시간 추정치만 새로 계산된 경우는 "바뀜"으로 세지 않아요.
      unchanged.push(before);
      return item;
    }
    moved.push({ before, after: item });
    return item;
  });
  const removed = trip.schedule.filter((item) => !afterIds.has(item.id));
  const schedule = sortItems(finalSchedule);
  return {
    schedule,
    unplaced,
    diff: { added, moved, removed, unchanged },
    summary: {
      added: added.length,
      moved: moved.length,
      removed: removed.length,
      unchanged: unchanged.length,
      unplaced: unplaced.length,
      kept: anchors.length,
    },
    noChange: added.length === 0 && moved.length === 0 && removed.length === 0,
  };
}

function unplacedReason(
  place: Place,
  window: MinuteRange,
  candidateDays: number,
  fullDays: number,
  reservation: { date?: LocalDate; time?: string } | null,
  restrictedByNow: boolean,
): Omit<UnplacedPlace, 'placeId'> {
  const name = place.name;
  const hours = openingWindow(place);
  if (reservation?.time) {
    const start = toMin(reservation.time);
    if (start < window.start || start + place.stayMinutes > Math.min(window.end, LAST_MINUTE)) {
      return {
        reason: 'reservation-time-outside-day',
        message: `${name} 예약 시각(${reservation.time})에 체류 시간을 더하면 추천 시간(09:00–21:00)을 벗어나요. 일정 만들기에서 시각을 직접 정해 주세요.`,
      };
    }
  }
  if (place.stayMinutes > window.end - window.start) {
    return {
      reason: 'too-long-for-day',
      message: `${name} 체류 시간이 추천 시간(09:00–21:00)보다 길어요. 체류 시간을 줄이거나 일정 만들기에서 시각을 직접 정해 주세요.`,
    };
  }
  if (hours) {
    const usable = Math.min(hours.end, window.end) - Math.max(hours.start, window.start);
    if (place.stayMinutes > usable) {
      return {
        reason: 'hours-too-short',
        message: `${name} 영업시간(${place.openTime}–${place.closeTime}) 안에 체류 시간이 들어가지 않아요.`,
      };
    }
  }
  if (candidateDays === 0) {
    return restrictedByNow
      ? { reason: 'no-days-left', message: `${josa(name, '을/를')} 넣을 남은 여행 날짜가 없어요.` }
      : { reason: 'no-gap', message: `${josa(name, '을/를')} 넣을 날짜가 없어요.` };
  }
  if (fullDays === candidateDays) {
    return {
      reason: 'days-full',
      message: `모든 날이 하루 최대 ${DAILY_CAP}곳으로 찼어요. 날짜를 늘리거나 우선순위를 조정해 보세요.`,
    };
  }
  return {
    reason: 'no-gap',
    message: `여행 기간 안에 ${name}의 영업시간·이동 시간을 맞출 빈 시간이 없어요. 체류 시간을 줄이거나 날짜를 늘려 보세요.`,
  };
}

// ───────────────────────── 충돌 감지 ─────────────────────────

export type ConflictCode =
  | 'missing-place'
  | 'invalid-time'
  | 'outside-trip'
  | 'outside-day'
  | 'outside-hours'
  | 'outside-hours-unverified'
  | 'overlap'
  | 'travel-short'
  | 'reservation-mismatch'
  | 'reservation-unscheduled';

export interface Conflict {
  /** 목록 key로 쓸 수 있는 안정된 값 */
  key: string;
  code: ConflictCode;
  /** error = 실제로 겹치거나 맞지 않음, warn = 확인이 필요함 */
  severity: 'error' | 'warn';
  itemIds: string[];
  placeIds: string[];
  date?: LocalDate;
  message: string;
}

/**
 * 앞 일정에서 이 일정까지 필요한 이동 시간과 근거.
 * 추정할 수 없으면 `minutes: null` (좌표가 없거나 너무 멀어요) — 화면은 "이동시간 확인 필요"로 보여 줘요.
 */
export function requiredTravel(trip: Trip, prev: ScheduleItem, item: ScheduleItem): { minutes: number | null; source: 'user' | 'estimated' } {
  if (item.travelSource === 'user') return { minutes: item.travelMinutes, source: 'user' };
  const places = placeMap(trip);
  return { minutes: travelBetween(places.get(prev.placeId), places.get(item.placeId)), source: 'estimated' };
}

export function detectConflicts(trip: Trip): Conflict[] {
  const places = placeMap(trip);
  const out: Conflict[] = [];
  const add = (conflict: Omit<Conflict, 'key'>) => out.push({ ...conflict, key: `${conflict.code}:${conflict.itemIds.join(',') || conflict.placeIds.join(',')}` });
  const nameOf = (item: ScheduleItem) => places.get(item.placeId)?.name ?? '장소 없는 일정';
  const valid: ScheduleItem[] = [];

  for (const item of trip.schedule) {
    const place = places.get(item.placeId);
    const name = nameOf(item);
    if (!place) {
      add({ code: 'missing-place', severity: 'error', itemIds: [item.id], placeIds: [], date: item.date, message: `일정에 연결된 장소가 없어요. 장소를 지웠다면 이 일정도 지워 주세요.` });
    }
    if (!isValidDate(item.date) || !isValidTime(item.start) || !isValidTime(item.end) || toMin(item.end) <= toMin(item.start)) {
      add({ code: 'invalid-time', severity: 'error', itemIds: [item.id], placeIds: place ? [place.id] : [], date: item.date, message: `${name} 끝나는 시각이 시작보다 빨라요. 일정은 날짜를 넘길 수 없어요.` });
      continue;
    }
    valid.push(item);
    if (item.date < trip.startDate || item.date > trip.endDate) {
      add({ code: 'outside-trip', severity: 'error', itemIds: [item.id], placeIds: place ? [place.id] : [], date: item.date, message: `${name} 일정(${formatMonthDay(item.date)})이 여행 기간 밖이에요.` });
    }
    const start = toMin(item.start);
    const end = toMin(item.end);
    const hours = openingWindow(place);
    if (place && hours && (start < hours.start || end > hours.end)) {
      add(
        place.hoursVerified
          ? { code: 'outside-hours', severity: 'error', itemIds: [item.id], placeIds: [place.id], date: item.date, message: `${name} 영업시간(${place.openTime}–${place.closeTime}) 밖이에요.` }
          : {
              code: 'outside-hours-unverified',
              severity: 'warn',
              itemIds: [item.id],
              placeIds: [place.id],
              date: item.date,
              message: `${name} 영업시간(${place.openTime}–${place.closeTime}) 밖이에요. 확인 안 된 영업시간이라 실제와 다를 수 있어요.`,
            },
      );
    }
  }

  // 같은 날 겹침·이동 시간. 숙소 체크인·체크아웃은 다른 일정과 겹쳐도 괜찮아요(숙소를 잡아 두고 다른 일정을 보러 가요).
  const stayIds = new Set(trip.places.filter((place) => place.category === '숙소').map((place) => place.id));
  const byDate = new Map<LocalDate, ScheduleItem[]>();
  for (const item of valid) byDate.set(item.date, [...(byDate.get(item.date) ?? []), item]);
  for (const [date, items] of byDate) {
    const sorted = sortItems(items);
    for (let i = 0; i < sorted.length; i += 1) {
      const a = sorted[i];
      if (!a) continue;
      for (let j = i + 1; j < sorted.length; j += 1) {
        const b = sorted[j];
        if (!b || toMin(b.start) >= toMin(a.end)) break;
        if (stayIds.has(a.placeId) || stayIds.has(b.placeId)) continue;
        add({
          code: 'overlap',
          severity: 'error',
          itemIds: [a.id, b.id],
          placeIds: [a.placeId, b.placeId],
          date,
          message: `${josa(nameOf(a), '와/과')} ${nameOf(b)} 시간이 겹쳐요.`,
        });
      }
      const next = sorted[i + 1];
      if (!next) continue;
      const gap = toMin(next.start) - toMin(a.end);
      if (gap < 0) continue; // 겹침으로 이미 알려요
      const need = requiredTravel(trip, a, next);
      // 모르는 이동으로 충돌을 지어내지 않아요 (겹침은 위에서 그대로 알려요)
      if (need.minutes !== null && gap < need.minutes) {
        add({
          code: 'travel-short',
          severity: need.source === 'user' ? 'error' : 'warn',
          itemIds: [a.id, next.id],
          placeIds: [a.placeId, next.placeId],
          date,
          message: `${nameOf(a)}에서 ${nameOf(next)}까지 이동 시간이 모자라요. ${need.source === 'user' ? '직접 입력' : '추정'} ${need.minutes}분이 필요한데 ${gap}분 있어요.`,
        });
      }
    }
  }

  // 예약
  for (const place of trip.places) {
    const reservation = reservationOf(place);
    if (!reservation) continue;
    const items = trip.schedule.filter((item) => item.placeId === place.id);
    const label = [reservation.date ? formatMonthDay(reservation.date) : '', reservation.time ?? ''].filter(Boolean).join(' ');
    if (items.length === 0) {
      add({ code: 'reservation-unscheduled', severity: 'warn', itemIds: [], placeIds: [place.id], date: reservation.date, message: `${place.name} 예약(${label})이 아직 일정에 없어요.` });
      continue;
    }
    const matches = items.some((item) => (!reservation.date || item.date === reservation.date) && (!reservation.time || item.start === reservation.time));
    if (!matches) {
      const first = sortItems(items)[0];
      add({
        code: 'reservation-mismatch',
        severity: 'error',
        itemIds: items.map((item) => item.id),
        placeIds: [place.id],
        date: first?.date,
        message: `${place.name} 예약은 ${label}인데 일정은 ${first ? `${formatMonthDay(first.date)} ${first.start}` : '다른 시각'}이에요.`,
      });
    }
  }

  const severityRank = { error: 0, warn: 1 } as const;
  return out.sort((a, b) => (a.date ?? '9999').localeCompare(b.date ?? '9999') || severityRank[a.severity] - severityRank[b.severity] || a.key.localeCompare(b.key));
}

/** 일정 id → 그 일정에 걸린 충돌 */
export function conflictsByItem(conflicts: readonly Conflict[]): Map<string, Conflict[]> {
  const map = new Map<string, Conflict[]>();
  for (const conflict of conflicts) {
    for (const id of conflict.itemIds) map.set(id, [...(map.get(id) ?? []), conflict]);
  }
  return map;
}

// ───────────────────────── 편집 도우미 ─────────────────────────

export type EditErrorCode = 'not-found' | 'fixed' | 'edge' | 'outside-trip' | 'invalid';

export interface EditResult {
  trip: Trip;
  /** 시각이 바뀐 다른 일정의 바뀌기 전 모습 (화면이 알리고 되돌릴 수 있게) */
  changed: ScheduleItem[];
  error?: { code: EditErrorCode; message: string };
}

interface EditOptions {
  stamp?: string;
}

function fail(trip: Trip, code: EditErrorCode, message: string): EditResult {
  return { trip, changed: [], error: { code, message } };
}

function replaceItems(trip: Trip, updates: readonly ScheduleItem[]): Trip {
  const map = new Map(updates.map((item) => [item.id, item]));
  return { ...trip, schedule: trip.schedule.map((item) => map.get(item.id) ?? item) };
}

/**
 * 고정하지 않은 일정들을 순서대로 시간에 흘려 넣어요. 고정(또는 얼려 둔) 일정은 건너뛰어요.
 * 돌려주는 값은 시각이 새로 정해진 일정들이에요.
 */
function flow(trip: Trip, date: LocalDate, frozen: readonly ScheduleItem[], order: readonly ScheduleItem[], base: number, stamp: string): ScheduleItem[] {
  const places = placeMap(trip);
  const anchors = sortItems(frozen);
  const out: ScheduleItem[] = [];
  let cursorEnd: number | null = null;
  let prevPlace: Place | undefined;
  for (const item of order) {
    const place = places.get(item.placeId);
    const duration = Math.max(GRID_MINUTES, itemDuration(item));
    let start = base;
    let travel = 0;
    for (let guard = 0; guard <= anchors.length + 1; guard += 1) {
      travel = cursorEnd === null ? 0 : item.travelSource === 'user' ? item.travelMinutes : travelForTiming(prevPlace, place);
      start = cursorEnd === null ? base : Math.max(base, ceilGrid(cursorEnd + travel));
      const end = start + duration;
      const blocking = anchors.find((anchor) => {
        const anchorPlace = places.get(anchor.placeId);
        return toMin(anchor.start) < end + travelForTiming(place, anchorPlace) && toMin(anchor.end) + travelForTiming(anchorPlace, place) > start;
      });
      if (!blocking) break;
      cursorEnd = Math.max(cursorEnd ?? 0, toMin(blocking.end));
      prevPlace = places.get(blocking.placeId);
      base = Math.max(base, toMin(blocking.end));
    }
    // 날짜를 넘기지 않아요: 23:59를 넘으면 끝을 23:59에 맞춰요(겹치면 충돌로 보여요).
    if (start + duration > LAST_MINUTE) start = Math.max(0, floorGrid(LAST_MINUTE - duration));
    const next: ScheduleItem = {
      ...item,
      date,
      start: minutesToTime(start),
      end: minutesToTime(Math.min(LAST_MINUTE, start + duration)),
      travelMinutes: item.travelSource === 'user' ? item.travelMinutes : travel,
      updatedAt: stamp,
    };
    out.push(next);
    cursorEnd = toMin(next.end);
    prevPlace = place;
  }
  return out;
}

function changedFrom(trip: Trip, updates: readonly ScheduleItem[]): { real: ScheduleItem[]; before: ScheduleItem[] } {
  const beforeById = new Map(trip.schedule.map((item) => [item.id, item]));
  const real: ScheduleItem[] = [];
  const before: ScheduleItem[] = [];
  for (const item of updates) {
    const prior = beforeById.get(item.id);
    if (!prior) continue;
    if (sameSlot(prior, item) && prior.travelMinutes === item.travelMinutes) continue;
    real.push(item);
    if (!sameSlot(prior, item)) before.push(prior);
  }
  return { real, before };
}

/**
 * 하루 안의 순서를 바꿔요(끌어 놓기). 처음 달라진 자리부터 고정하지 않은 일정을 다시 이어 붙여요.
 * 고정 일정은 시각 그대로 두고 그 앞뒤로 흘려 넣어요.
 */
export function reorderDay(trip: Trip, date: LocalDate, orderedIds: readonly string[], options: EditOptions = {}): EditResult {
  const stamp = options.stamp ?? trip.updatedAt;
  const day = sortItems(trip.schedule.filter((item) => item.date === date));
  const movable = day.filter((item) => !item.fixed);
  const byId = new Map(movable.map((item) => [item.id, item]));
  const requested = orderedIds.map((id) => byId.get(id)).filter((item): item is ScheduleItem => !!item);
  if (requested.length !== movable.length) return fail(trip, 'invalid', '순서를 바꿀 일정을 찾지 못했어요. 일정은 그대로예요.');
  let first = 0;
  while (first < movable.length && movable[first]?.id === requested[first]?.id) first += 1;
  if (first >= movable.length) return { trip, changed: [] };
  const firstChanged = movable[first];
  const base = firstChanged ? Math.min(...requested.slice(first).map((item) => toMin(item.start))) : dayWindow().start;
  const frozen = [...day.filter((item) => item.fixed), ...requested.slice(0, first)];
  const placed = flow(trip, date, frozen, requested.slice(first), base, stamp);
  const { real, before } = changedFrom(trip, placed);
  return { trip: replaceItems(trip, real), changed: before };
}

/** 위로·아래로: 고정하지 않은 바로 옆 일정과 순서를 바꾸고 그 뒤를 다시 이어 붙여요. */
export function moveItem(trip: Trip, itemId: string, direction: 'up' | 'down', options: EditOptions = {}): EditResult {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item) return fail(trip, 'not-found', '일정을 찾지 못했어요.');
  if (item.fixed) return fail(trip, 'fixed', '고정한 일정은 고정을 풀고 옮겨 주세요.');
  const movable = sortItems(trip.schedule.filter((entry) => entry.date === item.date && !entry.fixed));
  const index = movable.findIndex((entry) => entry.id === itemId);
  const target = direction === 'up' ? index - 1 : index + 1;
  if (index < 0 || target < 0 || target >= movable.length) {
    return fail(trip, 'edge', direction === 'up' ? '이미 그날 첫 일정이에요.' : '이미 그날 마지막 일정이에요.');
  }
  const ids = movable.map((entry) => entry.id);
  [ids[index], ids[target]] = [ids[target] as string, ids[index] as string];
  return reorderDay(trip, item.date, ids, options);
}

/** 그날의 빈 시간 중 이 장소가 들어갈 첫 자리. 없으면 마지막 일정 뒤(활동 시간을 넘으면 충돌로 보여요). */
export function findSlot(trip: Trip, date: LocalDate, placeId: string, stayMinutes: number, excludeId?: string): { start: number; travel: number; fits: boolean } {
  const places = placeMap(trip);
  const place = places.get(placeId);
  const window = dayWindow();
  const hours = openingWindow(place);
  const items = sortItems(trip.schedule.filter((item) => item.date === date && item.id !== excludeId));
  const candidates: { from: number; prev?: ScheduleItem }[] = [{ from: window.start }];
  for (const item of items) candidates.push({ from: toMin(item.end), prev: item });
  for (const candidate of candidates) {
    const travel = candidate.prev ? travelForTiming(places.get(candidate.prev.placeId), place) : 0;
    const start = ceilGrid(Math.max(candidate.from + travel, window.start, hours?.start ?? 0));
    const end = start + stayMinutes;
    if (end > window.end || (hours && end > hours.end)) continue;
    const clash = items.some((item) => {
      const other = places.get(item.placeId);
      return toMin(item.start) < end + travelForTiming(place, other) && toMin(item.end) + travelForTiming(other, place) > start;
    });
    if (!clash) return { start, travel, fits: true };
  }
  const last = items[items.length - 1];
  const travel = last ? travelForTiming(places.get(last.placeId), place) : 0;
  let start = last ? ceilGrid(toMin(last.end) + travel) : window.start;
  if (start + stayMinutes > LAST_MINUTE) start = Math.max(0, floorGrid(LAST_MINUTE - stayMinutes));
  return { start, travel, fits: false };
}

/**
 * 장소를 그날 일정에 넣어요. 예약 날짜·시각이 그날이면 예약 시각에 고정으로 넣어요.
 * 시작 시각을 주면 그 시각에(사용자가 정한 시각 = 그대로), 없으면 첫 빈 자리에 넣어요.
 */
export function addPlaceToSchedule(
  trip: Trip,
  placeId: string,
  date: LocalDate,
  options: EditOptions & { start?: string; makeId?: () => string } = {},
): EditResult & { item?: ScheduleItem; fits?: boolean } {
  const place = trip.places.find((entry) => entry.id === placeId);
  if (!place) return fail(trip, 'not-found', '장소를 찾지 못했어요.');
  if (date < trip.startDate || date > trip.endDate) return fail(trip, 'outside-trip', '여행 기간 안의 날짜를 골라 주세요.');
  const stamp = options.stamp ?? trip.updatedAt;
  const reserved = place.reservedDate === date && place.reservedTime ? place.reservedTime : undefined;
  let start: number;
  let travel = 0;
  let fits = true;
  if (options.start && isValidTime(options.start)) start = toMin(options.start);
  else if (reserved) start = toMin(reserved);
  else {
    const slot = findSlot(trip, date, placeId, place.stayMinutes);
    start = slot.start;
    travel = slot.travel;
    fits = slot.fits;
  }
  const end = Math.min(LAST_MINUTE, start + place.stayMinutes);
  const item: ScheduleItem = {
    id: (options.makeId ?? (() => newId('si')))(),
    placeId,
    date,
    start: minutesToTime(start),
    end: minutesToTime(end),
    fixed: !!reserved,
    travelMinutes: travel,
    travelSource: 'estimated',
    updatedAt: stamp,
  };
  return { trip: { ...trip, schedule: [...trip.schedule, item] }, changed: [], item, fits };
}

/** 그날 일정끼리 시각이 겹치는 짝의 수 */
function overlapCount(items: readonly ScheduleItem[]): number {
  const day = sortItems(items);
  let count = 0;
  let last = -1;
  for (const item of day) {
    if (toMin(item.start) < last) count += 1;
    last = Math.max(last, toMin(item.end));
  }
  return count;
}

/**
 * 장소를 그날 일정의 index번째 자리(시각 순서, 0 = 맨 앞, 일정 수 = 맨 뒤)에 끼워 넣어요.
 * 앞 일정이 끝나고 이동한 뒤에 시작하고, 뒤의 고정하지 않은 일정은 겹치지 않을 만큼만 밀어요(당기지 않아요).
 * 빈 날은 addPlaceToSchedule처럼 첫 빈 자리에, 그날 예약 시각이 있는 장소는 예약 시각에 고정으로 넣어요.
 * fits가 false면 고정 일정과 겹치거나 하루 끝(21:00)을 넘긴다는 뜻이에요.
 */
export function insertPlaceAt(
  trip: Trip,
  placeId: string,
  date: LocalDate,
  index: number,
  options: EditOptions & { makeId?: () => string } = {},
): EditResult & { item?: ScheduleItem; fits?: boolean } {
  const place = trip.places.find((entry) => entry.id === placeId);
  if (!place) return fail(trip, 'not-found', '장소를 찾지 못했어요.');
  const day = sortItems(trip.schedule.filter((entry) => entry.date === date));
  if (day.length === 0 || (place.reservedDate === date && !!place.reservedTime)) {
    const added = addPlaceToSchedule(trip, placeId, date, options);
    // 예약 시각은 옮기지 않아서, 그 시각에 다른 일정이 있으면 겹친다고 알려요
    return day.length === 0 || added.error ? added : { ...added, fits: overlapCount(added.trip.schedule.filter((entry) => entry.date === date)) <= overlapCount(day) };
  }
  const at = Math.min(day.length, Math.max(0, Math.floor(index)));
  const window = dayWindow();
  const prev = day[at - 1];
  const next = day[at];
  const places = placeMap(trip);
  const travel = prev ? travelForTiming(places.get(prev.placeId), place) : 0;
  let start = window.start;
  if (prev) start = ceilGrid(toMin(prev.end) + travel);
  else if (next) {
    // 맨 앞: 하루 시작(09:00). 첫 일정이 이르면 08:00까지는 앞당겨 시작하고, 그래도 모자라면 뒤를 밀어요
    const first = toMin(next.start);
    const before = floorGrid(first - place.stayMinutes - travelForTiming(place, places.get(next.placeId)));
    start = Math.max(Math.min(EARLY_START, first), Math.min(window.start, before));
  }
  // 문 여는 시각까지 기다려도 뒤 일정과 부딪히지 않으면 그때 시작해요
  const opens = openingWindow(place)?.start;
  if (opens !== undefined && opens > start) {
    const waited = ceilGrid(opens);
    const room = next ? toMin(next.start) - travelForTiming(place, places.get(next.placeId)) : window.end;
    if (waited + place.stayMinutes <= room) start = waited;
  }
  if (start + place.stayMinutes > LAST_MINUTE) start = Math.max(0, floorGrid(LAST_MINUTE - place.stayMinutes));
  const added = addPlaceToSchedule(trip, placeId, date, { ...options, start: minutesToTime(start) });
  if (added.error || !added.item) return added;
  const item: ScheduleItem = { ...added.item, travelMinutes: travel };
  const withItem = replaceItems(added.trip, [item]);
  const pushed = pushAfter(withItem, item, day.slice(at), options.stamp ?? trip.updatedAt);
  const result = replaceItems(withItem, pushed.updates);
  const onDay = result.schedule.filter((entry) => entry.date === date);
  const fits = toMin(item.end) <= window.end && overlapCount(onDay) <= overlapCount(day);
  return { trip: result, changed: pushed.before, item, fits };
}

export interface PlacePreview {
  /** 들어갈 시각 */
  start: string;
  end: string;
  /** 뒤로 밀리는 일정 수와, 그중 가장 많이 밀리는 시간(분) */
  pushed: number;
  maxDelay: number;
  /** false면 빈 시간이 없어 겹치거나 하루 끝을 넘겨요 */
  fits: boolean;
}

/** 넣기 전에 미리 보기: 저장하지 않고 어디에 들어가고 뒤 일정이 얼마나 밀리는지 알려 줘요. index가 null이면 첫 빈 자리. */
export function previewPlaceAt(trip: Trip, placeId: string, date: LocalDate, index: number | null): PlacePreview | null {
  const options = { makeId: () => 'preview' };
  const result = index === null ? addPlaceToSchedule(trip, placeId, date, options) : insertPlaceAt(trip, placeId, date, index, options);
  if (result.error || !result.item) return null;
  return { start: result.item.start, end: result.item.end, ...pushSummary(result), fits: result.fits !== false };
}

/** 편집 결과에서 함께 밀린 일정 수와 가장 많이 밀린 시간(분). exceptId는 직접 고친 일정이에요. */
export function pushSummary(result: EditResult, exceptId?: string): { pushed: number; maxDelay: number } {
  const others = result.changed.filter((item) => item.id !== exceptId);
  let maxDelay = 0;
  for (const before of others) {
    const after = result.trip.schedule.find((item) => item.id === before.id);
    if (after) maxDelay = Math.max(maxDelay, toMin(after.start) - toMin(before.start));
  }
  return { pushed: others.length, maxDelay };
}

/** 일정을 지워요. 지운 일정을 돌려줘요 (되돌리기용). */
export function removeItem(trip: Trip, itemId: string): { trip: Trip; removed?: ScheduleItem } {
  const removed = trip.schedule.find((item) => item.id === itemId);
  if (!removed) return { trip };
  return { trip: { ...trip, schedule: trip.schedule.filter((item) => item.id !== itemId) }, removed };
}

/**
 * 다른 날로 옮겨요. 고정 일정은 같은 시각 그대로, 아니면 그날 첫 빈 자리로 가요.
 * 원래 날의 다른 일정은 건드리지 않아요.
 */
export function moveItemToDate(trip: Trip, itemId: string, date: LocalDate, options: EditOptions = {}): EditResult {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item) return fail(trip, 'not-found', '일정을 찾지 못했어요.');
  if (date < trip.startDate || date > trip.endDate) return fail(trip, 'outside-trip', '여행 기간 안의 날짜를 골라 주세요.');
  if (item.date === date) return { trip, changed: [] };
  const stamp = options.stamp ?? trip.updatedAt;
  if (item.fixed) return { trip: replaceItems(trip, [{ ...item, date, updatedAt: stamp }]), changed: [] };
  const duration = Math.max(GRID_MINUTES, itemDuration(item));
  const slot = findSlot(trip, date, item.placeId, duration, item.id);
  const next: ScheduleItem = {
    ...item,
    date,
    start: minutesToTime(slot.start),
    end: minutesToTime(Math.min(LAST_MINUTE, slot.start + duration)),
    travelMinutes: item.travelSource === 'user' ? item.travelMinutes : slot.travel,
    updatedAt: stamp,
  };
  return { trip: replaceItems(trip, [next]), changed: [] };
}

/**
 * 한 일정의 시작 시각·머무는 시간을 바꿔요(사용자가 정한 값 그대로).
 * 그 뒤의 고정하지 않은 일정이 겹치거나 이동 시간이 모자라게 되면 필요한 만큼만 뒤로 밀고, 민 일정을 changed로 알려요.
 */
export function setItemTime(trip: Trip, itemId: string, patch: { start?: string; stayMinutes?: number }, options: EditOptions & { pushFollowing?: boolean } = {}): EditResult {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item) return fail(trip, 'not-found', '일정을 찾지 못했어요.');
  const stamp = options.stamp ?? trip.updatedAt;
  const start = patch.start !== undefined ? patch.start : item.start;
  if (!isValidTime(start)) return fail(trip, 'invalid', '시각을 HH:mm 형식으로 입력해 주세요.');
  const stay = Math.round(patch.stayMinutes ?? itemDuration(item));
  if (!Number.isFinite(stay) || stay < 1) return fail(trip, 'invalid', '머무는 시간을 1분 이상으로 입력해 주세요.');
  const startMin = toMin(start);
  if (startMin + stay > LAST_MINUTE) {
    return fail(trip, 'invalid', `일정은 날짜를 넘길 수 없어요. ${minutesToTime(LAST_MINUTE - stay)} 전에 시작해 주세요.`);
  }
  // 시작 시각을 직접 바꾸면 "직접 정한 시각"이 돼요 → 추천 일정이 옮기지 않아요
  const userTime = patch.start !== undefined && patch.start !== item.start;
  const updated: ScheduleItem = { ...item, start, end: minutesToTime(startMin + stay), ...(userTime ? { timeSource: 'user' as const } : {}), updatedAt: stamp };
  let next = replaceItems(trip, [updated]);
  if (options.pushFollowing === false) return { trip: next, changed: [] };
  const pushed = pushFollowing(next, itemId, stamp);
  next = replaceItems(next, pushed.updates);
  return { trip: next, changed: pushed.before };
}

function pushFollowing(trip: Trip, itemId: string, stamp: string): { updates: ScheduleItem[]; before: ScheduleItem[] } {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item) return { updates: [], before: [] };
  const day = sortItems(trip.schedule.filter((entry) => entry.date === item.date));
  const index = day.findIndex((entry) => entry.id === itemId);
  return pushAfter(trip, item, day.slice(index + 1), stamp);
}

/** item 뒤에 오는 일정들(순서대로)을 겹치지 않을 만큼만 뒤로 밀어요. 고정 일정은 그대로 두고, 이미 떨어져 있으면 멈춰요. */
function pushAfter(trip: Trip, item: ScheduleItem, following: readonly ScheduleItem[], stamp: string): { updates: ScheduleItem[]; before: ScheduleItem[] } {
  const places = placeMap(trip);
  const updates: ScheduleItem[] = [];
  const before: ScheduleItem[] = [];
  let prev = item;
  for (const entry of following) {
    if (entry.fixed) {
      if (toMin(entry.end) > toMin(prev.end)) prev = entry;
      continue;
    }
    const travel = entry.travelSource === 'user' ? entry.travelMinutes : travelForTiming(places.get(prev.placeId), places.get(entry.placeId));
    const need = ceilGrid(toMin(prev.end) + travel);
    if (toMin(entry.start) >= need) break; // 이미 충분히 떨어져 있으면 더 밀지 않아요
    const duration = itemDuration(entry);
    let start = need;
    if (start + duration > LAST_MINUTE) start = Math.max(0, floorGrid(LAST_MINUTE - duration));
    // 하루 끝에 걸려 더 밀 수 없으면(취침처럼 23:59에 끝나는 일정) 앞당기지 않고 그대로 둬요. 겹치면 충돌로 보여요
    if (start <= toMin(entry.start)) {
      if (toMin(entry.end) > toMin(prev.end)) prev = entry;
      continue;
    }
    const moved = { ...entry, start: minutesToTime(start), end: minutesToTime(Math.min(LAST_MINUTE, start + duration)), travelMinutes: entry.travelSource === 'user' ? entry.travelMinutes : travel, updatedAt: stamp };
    updates.push(moved);
    before.push(entry);
    prev = moved;
  }
  return { updates, before };
}

/** 이동 시간을 직접 입력해요. null이면 추정으로 되돌려요(앞 일정 기준으로 다시 계산). */
export function setItemTravel(trip: Trip, itemId: string, minutes: number | null, options: EditOptions = {}): Trip {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item) return trip;
  const stamp = options.stamp ?? trip.updatedAt;
  if (minutes === null) {
    const day = sortItems(trip.schedule.filter((entry) => entry.date === item.date));
    const index = day.findIndex((entry) => entry.id === itemId);
    const prev = index > 0 ? day[index - 1] : undefined;
    const places = placeMap(trip);
    const estimate = prev ? travelForTiming(places.get(prev.placeId), places.get(item.placeId)) : 0;
    return replaceItems(trip, [{ ...item, travelMinutes: estimate, travelSource: 'estimated', updatedAt: stamp }]);
  }
  const clamped = Math.max(0, Math.min(1440, Math.round(minutes)));
  return replaceItems(trip, [{ ...item, travelMinutes: clamped, travelSource: 'user', updatedAt: stamp }]);
}

/** "직접 정한 시각"을 풀어 추천 일정이 다시 시각을 정하게 해요 (auto), 또는 직접 정한 시각으로 표시해요 (user). */
export function setItemTimeSource(trip: Trip, itemId: string, timeSource: 'auto' | 'user', options: EditOptions = {}): Trip {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item || (item.timeSource ?? 'auto') === timeSource) return trip;
  return replaceItems(trip, [{ ...item, timeSource, updatedAt: options.stamp ?? trip.updatedAt }]);
}

export function setItemFixed(trip: Trip, itemId: string, fixed: boolean, options: EditOptions = {}): Trip {
  const item = trip.schedule.find((entry) => entry.id === itemId);
  if (!item || item.fixed === fixed) return trip;
  return replaceItems(trip, [{ ...item, fixed, updatedAt: options.stamp ?? trip.updatedAt }]);
}

/**
 * 화면에 보일 이동 시간: 그날 바로 앞 일정 기준. 첫 일정이면 null.
 * 저장된 추정치가 순서가 바뀌어 낡았을 수 있어서, 추정은 늘 다시 계산해요.
 * 추정할 수 없는 이동은 `{ minutes: null, source: 'estimated' }` → "이동시간 확인 필요".
 */
export function displayTravel(trip: Trip, item: ScheduleItem): { minutes: number | null; source: 'user' | 'estimated' } | null {
  const day = sortItems(trip.schedule.filter((entry) => entry.date === item.date));
  const index = day.findIndex((entry) => entry.id === item.id);
  const prev = index > 0 ? day[index - 1] : undefined;
  if (!prev) return item.travelSource === 'user' && item.travelMinutes > 0 ? { minutes: item.travelMinutes, source: 'user' } : null;
  return requiredTravel(trip, prev, item);
}

/**
 * 앞 일정에서 이 일정까지 이동 수단별 어림 시간과 두 곳의 좌표(지도 앱 길찾기용).
 * 첫 일정이거나 좌표가 없거나 너무 멀면 null — 시간을 지어내지 않아요.
 */
export function travelModes(trip: Trip, item: ScheduleItem): (NonNullable<ReturnType<typeof travelModeEstimates>> & { from: LatLng; to: LatLng }) | null {
  const day = sortItems(trip.schedule.filter((entry) => entry.date === item.date));
  const prev = day[day.findIndex((entry) => entry.id === item.id) - 1];
  if (!prev) return null;
  const from = trip.places.find((place) => place.id === prev.placeId);
  const to = trip.places.find((place) => place.id === item.placeId);
  if (!hasCoords(from) || !hasCoords(to)) return null;
  const estimates = travelModeEstimates(from, to);
  return estimates ? { ...estimates, from: { lat: from.lat, lng: from.lng }, to: { lat: to.lat, lng: to.lng } } : null;
}

// ───────────────────────── 추천 결과 요약 (배너) ─────────────────────────

export interface RecommendationReport {
  /** 추천이 새로 넣거나 시각을 정한 일정 수 (added + moved) */
  placed: number;
  added: number;
  moved: number;
  /** 그대로 둔 일정 수 (고정·직접 정한 시각·예약·지난 일정 포함) */
  kept: number;
  removed: number;
  /** 앞 일정에서 오는 이동이 추정인 일정 수 */
  estimatedTravel: number;
  /** 이동 시간을 추정할 수 없는 일정 수 ("이동시간 확인 필요") */
  unknownTravel: number;
  /** 영업시간이 없거나 확인 안 된 장소 수 */
  unconfirmedHours: number;
  /** 넣지 못한 장소 수 */
  unplaced: number;
}

/** 추천을 적용한 뒤 배너에 쓸 숫자 (PRD AC-ID3-6). 결과 일정 기준이에요. */
export function recommendationReport(trip: Trip, result: AutoScheduleResult): RecommendationReport {
  const applied: Trip = { ...trip, schedule: result.schedule };
  const places = placeMap(trip);
  let estimatedTravel = 0;
  let unknownTravel = 0;
  for (const item of result.schedule) {
    const travel = displayTravel(applied, item);
    if (!travel || travel.source === 'user') continue;
    if (travel.minutes === null) unknownTravel += 1;
    else if (travel.minutes > 0) estimatedTravel += 1;
  }
  const unconfirmedHours = new Set(result.schedule.filter((item) => hoursUnconfirmed(places.get(item.placeId))).map((item) => item.placeId)).size;
  return {
    placed: result.summary.added + result.summary.moved,
    added: result.summary.added,
    moved: result.summary.moved,
    kept: result.summary.unchanged,
    removed: result.summary.removed,
    estimatedTravel,
    unknownTravel,
    unconfirmedHours,
    unplaced: result.summary.unplaced,
  };
}
