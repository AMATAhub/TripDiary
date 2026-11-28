/**
 * 캘린더 계산: 월 격자(주 × 7일)와 날짜별 색인. 전부 순수 함수예요.
 * 날짜는 항상 여행에 저장된 현지 날짜 문자열(YYYY-MM-DD)에서 가져오고, 타임스탬프로 계산하지 않아요.
 */
import { type LocalDate, addDays, daysInMonth, diffDays, eachDate, formatDate, weekday } from './date';
import type { Trip } from './types';

export interface CalendarCell {
  date: LocalDate;
  /** 보고 있는 달에 속하는 칸인지 (앞뒤 달 칸은 흐리게 보여 줘요) */
  inMonth: boolean;
  /** 0 = 일요일 … 6 = 토요일 */
  weekday: number;
}

/** 일~토 순서의 주 목록. 1일이 있는 주부터 말일이 있는 주까지 (4~6주). */
export function monthWeeks(year: number, month: number): CalendarCell[][] {
  const first = formatDate({ y: year, m: month, d: 1 });
  const last = formatDate({ y: year, m: month, d: daysInMonth(year, month) });
  const gridStart = addDays(first, -weekday(first));
  const gridEnd = addDays(last, 6 - weekday(last));
  const dates = eachDate(gridStart, gridEnd);
  const weeks: CalendarCell[][] = [];
  for (let index = 0; index < dates.length; index += 7) {
    weeks.push(
      dates.slice(index, index + 7).map((date) => {
        const inMonth = date >= first && date <= last;
        return { date, inMonth, weekday: weekday(date) };
      }),
    );
  }
  return weeks;
}

export interface DayItem {
  tripId: string;
  id: string;
  placeName: string;
  start: string;
  end: string;
}

export interface DayVisit {
  tripId: string;
  id: string;
  title: string;
  time?: string;
}

export interface DayEntry {
  /** 이 날이 여행 기간에 들어 있는 여행 id (입력 순서) */
  tripIds: string[];
  /** 시작 시각 순 */
  items: DayItem[];
  visits: DayVisit[];
}

export type DateIndex = ReadonlyMap<LocalDate, DayEntry>;

export const EMPTY_DAY: DayEntry = Object.freeze({ tripIds: [], items: [], visits: [] }) as DayEntry;

/** 날짜 → 그날의 여행·일정·방문 기록. 한 번 만들어 두고 칸마다 조회해요. */
export function buildDateIndex(trips: readonly Trip[]): DateIndex {
  const index = new Map<LocalDate, DayEntry>();
  const entry = (date: LocalDate): DayEntry => {
    let found = index.get(date);
    if (!found) {
      found = { tripIds: [], items: [], visits: [] };
      index.set(date, found);
    }
    return found;
  };
  for (const trip of trips) {
    for (const date of eachDate(trip.startDate, trip.endDate)) entry(date).tripIds.push(trip.id);
    const names = new Map(trip.places.map((place) => [place.id, place.name] as const));
    for (const item of trip.schedule) {
      entry(item.date).items.push({ tripId: trip.id, id: item.id, placeName: names.get(item.placeId) ?? '장소', start: item.start, end: item.end });
    }
    for (const visit of trip.visits) {
      entry(visit.date).visits.push({ tripId: trip.id, id: visit.id, title: visit.title, time: visit.time });
    }
  }
  for (const value of index.values()) {
    value.items.sort((a, b) => a.start.localeCompare(b.start) || a.end.localeCompare(b.end));
    value.visits.sort((a, b) => (a.time ?? '99:99').localeCompare(b.time ?? '99:99'));
  }
  return index;
}

export function entryFor(index: DateIndex, date: LocalDate): DayEntry {
  return index.get(date) ?? EMPTY_DAY;
}

export type TripSpan = Pick<Trip, 'id' | 'startDate' | 'endDate'>;

export interface WeekSegment {
  tripId: string;
  /** 0..6 (일..토) */
  startCol: number;
  endCol: number;
  lane: number;
  /** 이전 주에서 이어져 와요 / 다음 주로 이어져요 */
  continuesBefore: boolean;
  continuesAfter: boolean;
}

export interface WeekLayout {
  segments: WeekSegment[];
  /** 칸마다 막대 줄이 모자라 그려지지 못한 여행 수 */
  overflow: number[];
}

/** 한 주에 겹치는 여행을 막대 줄(lane)에 배치해요. 시작일이 빠른 순, 같으면 긴 여행 먼저. */
export function weekLayout(week: readonly CalendarCell[], trips: readonly TripSpan[], maxLanes = 3): WeekLayout {
  const first = week[0]?.date;
  const last = week[week.length - 1]?.date;
  const overflow = new Array<number>(week.length).fill(0);
  if (!first || !last) return { segments: [], overflow };
  const overlapping = trips
    .filter((trip) => trip.startDate <= last && trip.endDate >= first)
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || b.endDate.localeCompare(a.endDate) || a.id.localeCompare(b.id));
  const laneEnds: number[] = [];
  const segments: WeekSegment[] = [];
  for (const trip of overlapping) {
    const startCol = trip.startDate < first ? 0 : diffDays(first, trip.startDate);
    const endCol = trip.endDate > last ? week.length - 1 : diffDays(first, trip.endDate);
    let lane = laneEnds.findIndex((end) => end < startCol);
    if (lane === -1) lane = laneEnds.length;
    laneEnds[lane] = endCol;
    if (lane >= maxLanes) {
      for (let col = startCol; col <= endCol; col += 1) overflow[col] = (overflow[col] ?? 0) + 1;
      continue;
    }
    segments.push({ tripId: trip.id, startCol, endCol, lane, continuesBefore: trip.startDate < first, continuesAfter: trip.endDate > last });
  }
  return { segments, overflow };
}

/** 격자 범위와 겹치는 여행만 남겨요 (50개 여행에서도 주마다 훑는 양을 줄여요). */
export function tripsInRange<T extends TripSpan>(trips: readonly T[], from: LocalDate, to: LocalDate): T[] {
  return trips.filter((trip) => trip.startDate <= to && trip.endDate >= from);
}
