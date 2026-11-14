/**
 * 여행 상태·정렬·홈 화면 계산·통계. 전부 순수 함수예요.
 * "오늘"은 항상 인자로 받아요 (호출하는 쪽이 여행지 시간대로 계산해 넘겨요).
 */
import {
  type LocalDate,
  addMonths,
  countDays,
  dateInTimeZone,
  diffDays,
  endOfMonth,
  maxDate,
  minDate,
  parseDate,
  rangesOverlap,
  startOfMonth,
  formatDate,
} from './date';
import type { PhotoMeta, Place, ScheduleItem, Trip, TripStatus } from './types';

/** 여행지 현지 기준 오늘 */
export function tripToday(trip: Pick<Trip, 'timezone'>, now: Date): LocalDate {
  return dateInTimeZone(now, trip.timezone);
}

export function tripStatus(trip: Trip, now: Date): TripStatus {
  if (trip.archived) return 'archived';
  const today = tripToday(trip, now);
  if (today < trip.startDate) return 'upcoming';
  if (today > trip.endDate) return 'past';
  return 'ongoing';
}

/** 여행 며칠째인지 (1부터). 여행 기간 밖이면 null */
export function tripDayNumber(trip: Trip, date: LocalDate): number | null {
  if (date < trip.startDate || date > trip.endDate) return null;
  return diffDays(trip.startDate, date) + 1;
}

export function tripTitlePlace(trip: Pick<Trip, 'destinations'>): string {
  const first = trip.destinations[0];
  if (!first) return '';
  return first.country && first.country !== first.city ? `${first.city}, ${first.country}` : first.city;
}

export function sortSchedule(items: readonly ScheduleItem[]): ScheduleItem[] {
  return [...items].sort((a, b) => (a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)));
}

export function scheduleForDate(trip: Trip, date: LocalDate): ScheduleItem[] {
  return sortSchedule(trip.schedule.filter((item) => item.date === date));
}

export function placeById(trip: Trip, placeId: string | undefined): Place | undefined {
  return placeId ? trip.places.find((place) => place.id === placeId) : undefined;
}

/** 통계·지도·공유에 넣을 수 있는 실제 여행 (샘플 제외) */
export function realTrips(trips: readonly Trip[]): Trip[] {
  return trips.filter((trip) => !trip.isSample);
}

export interface HomeSelection {
  /** 지금 여행 중인 여행 (가장 먼저 시작한 것) */
  ongoing: Trip | null;
  /** 다음에 떠날 여행 */
  next: Trip | null;
  /** 지난 여행 (최근 것부터) */
  past: Trip[];
  upcoming: Trip[];
}

export function selectHome(trips: readonly Trip[], now: Date): HomeSelection {
  const active = trips.filter((trip) => !trip.archived);
  const ongoing = active.filter((trip) => tripStatus(trip, now) === 'ongoing').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const upcoming = active.filter((trip) => tripStatus(trip, now) === 'upcoming').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = active.filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate));
  return { ongoing: ongoing[0] ?? null, next: upcoming[0] ?? null, past, upcoming };
}

// ───────────────────────── 홈 캘린더 (6개월 타임라인) ─────────────────────────

export interface TimelineWindow {
  start: LocalDate; // 첫 달 1일
  end: LocalDate; // 여섯째 달 말일
  months: { year: number; month: number; label: string }[];
  totalDays: number;
}

export function timelineWindow(firstMonth: LocalDate, monthCount = 6): TimelineWindow {
  const start = startOfMonth(firstMonth);
  const months = Array.from({ length: monthCount }, (_, index) => {
    const { y, m } = parseDate(addMonths(start, index));
    return { year: y, month: m, label: `${m}월` };
  });
  const end = endOfMonth(addMonths(start, monthCount - 1));
  return { start, end, months, totalDays: countDays(start, end) };
}

/** 오늘이 들어 있는 반기(1~6월 / 7~12월)가 아니라, 오늘 달을 둘째 칸에 두는 창 */
export function defaultTimelineStart(today: LocalDate): LocalDate {
  return startOfMonth(addMonths(today, -1));
}

export interface TimelineChip {
  trip: Trip;
  /** 창 왼쪽 끝에서의 위치 0~1 (실제 시작일 기준) */
  offset: number;
  /** 겹침을 피하는 계단 줄 번호 (0부터) */
  lane: number;
}

/**
 * 창과 겹치는 여행을 실제 시작일 위치에 놓고, 가까운 칩끼리는 아래 줄로 내려요.
 * `chipSpan`은 칩 하나가 차지하는 가로 비율(0~1)이에요.
 */
export function layoutTimeline(trips: readonly Trip[], window: TimelineWindow, chipSpan = 0.27, maxLanes = 3): TimelineChip[] {
  const visible = trips
    .filter((trip) => !trip.archived && rangesOverlap(trip.startDate, trip.endDate, window.start, window.end))
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  const laneEnds: number[] = [];
  const chips: TimelineChip[] = [];
  for (const trip of visible) {
    const anchor = maxDate(trip.startDate, window.start);
    const offset = Math.min(Math.max(diffDays(window.start, anchor) / window.totalDays, 0), 1 - chipSpan);
    let lane = laneEnds.findIndex((end) => end <= offset);
    if (lane === -1) lane = laneEnds.length < maxLanes ? laneEnds.length : laneEnds.indexOf(Math.min(...laneEnds));
    laneEnds[lane] = offset + chipSpan;
    chips.push({ trip, offset, lane });
  }
  return chips;
}

// ───────────────────────── 통계 ─────────────────────────

/** 오늘까지 실제로 여행한 날 수 (지난 여행은 전체, 여행 중이면 오늘까지) */
export function traveledDays(trip: Trip, now: Date): number {
  const today = tripToday(trip, now);
  if (today < trip.startDate) return 0;
  return countDays(trip.startDate, minDate(trip.endDate, today));
}

export type CountryStatus = 'visited' | 'planned';

export interface CountryInfo {
  code: string;
  name: string;
  status: CountryStatus;
  /** 가장 최근 방문(또는 가장 가까운 계획)의 달 YYYY-MM */
  month: string;
  cities: { name: string; lat?: number; lng?: number }[];
}

/** 국가별 다녀옴/계획 상태. 다녀온 적이 있으면 계획이 있어도 '다녀옴'이에요. */
export function countryStatuses(trips: readonly Trip[], now: Date): CountryInfo[] {
  const map = new Map<string, CountryInfo>();
  const ordered = realTrips(trips)
    .filter((trip) => !trip.archived || tripStatus({ ...trip, archived: false }, now) === 'past')
    .sort((a, b) => a.startDate.localeCompare(b.startDate));
  for (const trip of ordered) {
    const base = tripStatus({ ...trip, archived: false }, now);
    const status: CountryStatus = base === 'upcoming' ? 'planned' : 'visited';
    for (const destination of trip.destinations) {
      const key = destination.countryCode || `name:${destination.country}`;
      if (!destination.country && !destination.countryCode) continue;
      const month = (status === 'visited' ? trip.endDate : trip.startDate).slice(0, 7);
      const existing = map.get(key);
      const city = { name: destination.city, lat: destination.lat, lng: destination.lng };
      if (!existing) {
        map.set(key, { code: destination.countryCode, name: destination.country, status, month, cities: [city] });
        continue;
      }
      if (!existing.cities.some((item) => item.name === city.name)) existing.cities.push(city);
      if (status === 'visited') {
        if (existing.status === 'planned' || month > existing.month) existing.month = month;
        existing.status = 'visited';
      }
    }
  }
  return [...map.values()];
}

export interface TravelStats {
  travelDays: number;
  countriesVisited: number;
  tripsPlanned: number;
  tripsDone: number;
  placesSaved: number;
}

export function travelStats(trips: readonly Trip[], now: Date): TravelStats {
  const real = realTrips(trips).filter((trip) => !trip.archived);
  const countries = countryStatuses(trips, now);
  return {
    travelDays: real.reduce((sum, trip) => sum + traveledDays(trip, now), 0),
    countriesVisited: countries.filter((country) => country.status === 'visited').length,
    tripsPlanned: real.filter((trip) => tripStatus(trip, now) === 'upcoming').length,
    tripsDone: real.filter((trip) => tripStatus(trip, now) === 'past').length,
    placesSaved: real.reduce((sum, trip) => sum + trip.places.length, 0),
  };
}

/** 연도별 여행한 날 수 (해를 넘기는 여행은 날짜별로 나눠 세요) */
export function travelDaysByYear(trips: readonly Trip[], now: Date): { year: number; days: number }[] {
  const byYear = new Map<number, number>();
  for (const trip of realTrips(trips)) {
    if (trip.archived) continue;
    const today = tripToday(trip, now);
    if (today < trip.startDate) continue;
    const last = minDate(trip.endDate, today);
    let cursor = trip.startDate;
    while (cursor <= last) {
      const { y } = parseDate(cursor);
      const yearEnd = formatDate({ y, m: 12, d: 31 });
      const segmentEnd = minDate(yearEnd, last);
      byYear.set(y, (byYear.get(y) ?? 0) + countDays(cursor, segmentEnd));
      cursor = formatDate({ y: y + 1, m: 1, d: 1 });
    }
  }
  return [...byYear.entries()].map(([year, days]) => ({ year, days })).sort((a, b) => a.year - b.year);
}

export function placeCategoryCounts(trips: readonly Trip[]): { category: string; count: number }[] {
  const counts = new Map<string, number>();
  for (const trip of realTrips(trips)) {
    for (const place of trip.places) counts.set(place.category, (counts.get(place.category) ?? 0) + 1);
  }
  return [...counts.entries()].map(([category, count]) => ({ category, count })).sort((a, b) => b.count - a.count);
}

/** 우선순위가 높은 순으로 담은 장소 이름 상위 N개 (홈 다음 여행 카드의 태그 칩) */
export function topPlaces(trip: Trip, count = 3): Place[] {
  return [...trip.places]
    .filter((place) => place.category !== '숙소')
    .sort((a, b) => a.priority - b.priority)
    .slice(0, count);
}

/** 일정에 올라간 순서대로 좌표가 있는 장소 (미니 지도 경로) */
export function routePoints(trip: Trip, date?: LocalDate): { name: string; lat: number; lng: number }[] {
  const items = sortSchedule(date ? trip.schedule.filter((item) => item.date === date) : trip.schedule);
  const scheduled = items.map((item) => placeById(trip, item.placeId));
  const source = scheduled.length > 0 ? scheduled : trip.places;
  const points: { name: string; lat: number; lng: number }[] = [];
  for (const place of source) {
    if (place && place.lat !== undefined && place.lng !== undefined && !points.some((p) => p.name === place.name)) {
      points.push({ name: place.name, lat: place.lat, lng: place.lng });
    }
  }
  return points;
}

/** 연결된 사진 중 표지로 쓸 첫 장 (촬영 시각 → 가져온 시각 순). 없으면 undefined */
export function firstPhotoCover(tripId: string, photos: readonly PhotoMeta[]): string | undefined {
  let best: PhotoMeta | undefined;
  const key = (photo: PhotoMeta) => `${photo.takenAt ?? photo.date ?? '9999'}|${photo.createdAt}`;
  for (const photo of photos) {
    if (photo.tripId !== tripId) continue;
    if (!best || key(photo) < key(best)) best = photo;
  }
  return best ? `photo:${best.id}` : undefined;
}

/**
 * 여행 표지 참조: 사용자가 고른 표지(`trip.cover`)가 있으면 그대로, 없으면 첫 사진, 그것도 없으면 undefined(생성 그림).
 * 저장된 표지를 덮어쓰지 않는 화면용 계산이에요.
 */
export function tripCoverRef(trip: Pick<Trip, 'id' | 'cover'>, photos: readonly PhotoMeta[]): string | undefined {
  return trip.cover ?? firstPhotoCover(trip.id, photos);
}
