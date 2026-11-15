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

/**
 * 홈의 여행 중 · 다음 여행 · 지난 여행.
 * 샘플 여행은 실제 여행이 하나라도 있으면 빠져요(PRD AC-ID3-3, §10-2). 샘플만 있으면(첫 실행, R-SA1)
 * 빈 여행장 대신 샘플을 그대로 보여 주고, 화면이 "샘플 여행" 칩을 달아요.
 */
export function selectHome(trips: readonly Trip[], now: Date): HomeSelection {
  const unarchived = trips.filter((trip) => !trip.archived);
  const real = unarchived.filter((trip) => !trip.isSample);
  const active = real.length > 0 ? real : unarchived;
  const ongoing = active.filter((trip) => tripStatus(trip, now) === 'ongoing').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const upcoming = active.filter((trip) => tripStatus(trip, now) === 'upcoming').sort((a, b) => a.startDate.localeCompare(b.startDate));
  const past = active.filter((trip) => tripStatus(trip, now) === 'past').sort((a, b) => b.endDate.localeCompare(a.endDate));
  return { ongoing: ongoing[0] ?? null, next: upcoming[0] ?? null, past, upcoming };
}

// ───────────────────────── 계획 대비 다녀옴 (ID-1) ─────────────────────────

export interface PlanVsActual {
  /** 일정에 올린 서로 다른 장소 수 */
  planned: number;
  /** 그중 방문 기록이나 연결된 사진이 있는 장소 수 */
  visited: number;
  /** 계획에 없던 다녀온 곳 (계획에 없는 장소의 방문·사진, 장소 없는 방문 기록) */
  offPlan: number;
}

/**
 * "계획 N곳 · 다녀옴 M곳" (PRD AC-ID1-3, R-ST5).
 * M = 방문 기록 또는 사진이 연결된 서로 다른 계획 장소 수. 같은 장소에 방문과 사진이 둘 다 있어도 한 곳이에요.
 * 날짜·시각은 보지 않아요(시간대와 무관).
 */
export function planVsActual(trip: Pick<Trip, 'id' | 'places' | 'schedule' | 'visits'>, photos: readonly Pick<PhotoMeta, 'tripId' | 'placeId' | 'visitId'>[]): PlanVsActual {
  const placeIds = new Set(trip.places.map((place) => place.id));
  const planned = new Set(trip.schedule.map((item) => item.placeId).filter((id) => placeIds.has(id)));
  const planPlaceByItem = new Map(trip.schedule.map((item) => [item.id, item.placeId]));
  const visitsById = new Map(trip.visits.map((visit) => [visit.id, visit]));
  const visited = new Set<string>();
  const offPlan = new Set<string>();
  const mark = (placeId: string | undefined, fallbackKey: string) => {
    if (placeId && planned.has(placeId)) visited.add(placeId);
    else if (placeId && placeIds.has(placeId)) offPlan.add(`place:${placeId}`);
    else offPlan.add(fallbackKey);
  };
  for (const visit of trip.visits) {
    const placeId = visit.placeId ?? (visit.scheduleItemId ? planPlaceByItem.get(visit.scheduleItemId) : undefined);
    mark(placeId, `visit:${visit.id}`);
  }
  for (const photo of photos) {
    if (photo.tripId !== trip.id) continue;
    const visit = photo.visitId ? visitsById.get(photo.visitId) : undefined;
    if (visit) continue; // 방문 기록에 붙은 사진은 그 방문으로 이미 셌어요
    if (photo.placeId && placeIds.has(photo.placeId)) mark(photo.placeId, `place:${photo.placeId}`);
  }
  return { planned: planned.size, visited: visited.size, offPlan: offPlan.size };
}

/**
 * 그날 다녀온 계획 일정 id (방문 기록이나 연결된 사진이 있는 일정). 다이어리 타임라인과 같은 규칙이에요:
 * "다녀왔어요"로 남긴 방문은 그 일정에, 장소로만 연결된 방문·사진은 그날 그 장소의 첫 일정에 붙어요.
 */
export function visitedScheduleItems(trip: Pick<Trip, 'id' | 'schedule' | 'visits'>, date: LocalDate, photos: readonly Pick<PhotoMeta, 'tripId' | 'date' | 'placeId' | 'visitId'>[]): Set<string> {
  const items = sortSchedule(trip.schedule.filter((item) => item.date === date));
  const ids = new Set(items.map((item) => item.id));
  const firstByPlace = new Map<string, string>();
  for (const item of items) if (!firstByPlace.has(item.placeId)) firstByPlace.set(item.placeId, item.id);
  const out = new Set<string>();
  const visitTarget = new Map<string, string>();
  for (const visit of trip.visits) {
    if (visit.date !== date) continue;
    const target = (visit.scheduleItemId && ids.has(visit.scheduleItemId) ? visit.scheduleItemId : undefined) ?? (visit.placeId ? firstByPlace.get(visit.placeId) : undefined);
    if (target) {
      out.add(target);
      visitTarget.set(visit.id, target);
    }
  }
  for (const photo of photos) {
    if (photo.tripId !== trip.id || photo.date !== date) continue;
    const target = (photo.visitId ? visitTarget.get(photo.visitId) : undefined) ?? (photo.placeId ? firstByPlace.get(photo.placeId) : undefined);
    if (target) out.add(target);
  }
  return out;
}

/** 카드 문구: "계획 4곳 · 다녀옴 2곳". 계획 없이 다녀온 곳만 있으면 "다녀옴 n곳", 둘 다 없으면 null */
export function planVsActualLabel(value: PlanVsActual): string | null {
  if (value.planned === 0) return value.offPlan > 0 ? `다녀옴 ${value.offPlan}곳` : null;
  return `계획 ${value.planned}곳 · 다녀옴 ${value.visited}곳`;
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

/** 막대 안에 들어가는 내용 단계: 썸네일+이름+날짜 → 이름+날짜 → 이름 → 표시만(라벨은 막대 옆) */
export type TimelineBarMode = 'full' | 'text' | 'name' | 'mark';

export interface TimelineBar {
  trip: Trip;
  /** 겹침을 피하는 계단 줄 번호 (0부터) */
  lane: number;
  /** 막대의 왼쪽 위치와 길이(px) — 실제 시작일·여행 기간에 비례해요 */
  barLeft: number;
  barWidth: number;
  mode: TimelineBarMode;
  /** 라벨 위치: 막대 안 / 막대 오른쪽 / 막대 왼쪽 */
  labelSide: 'inside' | 'right' | 'left';
  /** 라벨 바깥일 때 라벨이 쓸 수 있는 길이(px) */
  labelWidth: number;
  /** 막대+라벨이 차지하는 발자국(px) — 같은 줄의 다른 여행과 겹치지 않아요 */
  left: number;
  width: number;
}

export interface TimelineBarOptions {
  /** 타임라인 가로 길이(px) */
  width: number;
  /** 이름·날짜 글자의 예상 길이(px) */
  measure: (trip: Trip) => { name: number; date: number };
  minBar?: number;
  gap?: number;
  maxLabel?: number;
  minLabel?: number;
  /** 막대 안쪽 여백(좌우 합)과 썸네일(28px)+간격 */
  padding?: number;
  thumb?: number;
}

/** 글자 폭 추정(px): 한글·전각은 글자 크기만큼, 영문·숫자는 약 0.58배. 넘치면 CSS 말줄임이 마무리해요. */
export function estimateTextWidth(text: string, size: number, bold = false): number {
  let total = 0;
  for (const char of text) total += (char.codePointAt(0) ?? 0) >= 0x1100 ? size * 1.02 : char === ' ' ? size * 0.32 : size * 0.58;
  return Math.ceil(total * (bold ? 1.06 : 1));
}

/**
 * 창과 겹치는 여행을 실제 날짜대로 놓아요: 막대의 왼쪽 = 시작일, 길이 = 창 안의 여행 기간(비례, 최소 `minBar`, 오른쪽 끝을 넘지 않음).
 * 막대가 넓으면 이름·날짜를 안에 쓰고(좁아지면 썸네일 → 날짜 순으로 줄여요), 좁으면 라벨을 막대 옆(오른쪽, 끝에 가까우면 왼쪽)에 놓아요.
 * 줄 쌓기는 막대+라벨의 발자국으로 해서 라벨끼리 겹치지 않아요.
 */
export function layoutTimelineBars(trips: readonly Trip[], window: TimelineWindow, options: TimelineBarOptions): TimelineBar[] {
  const { width: total, measure, minBar = 28, gap = 6, maxLabel = 190, minLabel = 56, padding = 16, thumb = 36 } = options;
  const visible = trips
    .filter((trip) => !trip.archived && rangesOverlap(trip.startDate, trip.endDate, window.start, window.end))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
  const laneEnds: number[] = [];
  const bars: TimelineBar[] = [];
  for (const trip of visible) {
    const first = maxDate(trip.startDate, window.start);
    const last = minDate(trip.endDate, window.end);
    const from = (diffDays(window.start, first) / window.totalDays) * total;
    const to = ((diffDays(window.start, last) + 1) / window.totalDays) * total;
    const barWidth = Math.min(Math.max(to - from, minBar), total);
    const barLeft = Math.max(0, Math.min(from, total - barWidth));
    const text = measure(trip);
    const natural = Math.min(maxLabel, Math.max(text.name, text.date));
    let mode: TimelineBarMode = 'mark';
    if (barWidth >= padding + thumb + Math.max(text.name, text.date)) mode = 'full';
    else if (barWidth >= padding + Math.max(text.name, text.date)) mode = 'text';
    else if (barWidth >= padding + text.name) mode = 'name';

    let placed: Omit<TimelineBar, 'trip' | 'barLeft' | 'barWidth' | 'mode'> | null = null;
    if (mode !== 'mark') {
      let lane = laneEnds.findIndex((end) => end <= barLeft);
      if (lane === -1) lane = laneEnds.length;
      placed = { lane, labelSide: 'inside', labelWidth: 0, left: barLeft, width: barWidth };
    } else {
      for (let candidate = 0; candidate <= laneEnds.length && !placed; candidate += 1) {
        const end = laneEnds[candidate] ?? 0;
        const rightRoom = total - (barLeft + barWidth + gap);
        const leftRoom = barLeft - gap - end;
        if (barLeft >= end && rightRoom >= Math.min(natural, minLabel)) {
          const labelWidth = Math.min(natural, rightRoom);
          placed = { lane: candidate, labelSide: 'right', labelWidth, left: barLeft, width: barWidth + gap + labelWidth };
        } else if (leftRoom >= Math.min(natural, minLabel) && barLeft + barWidth > end) {
          const labelWidth = Math.min(natural, leftRoom);
          placed = { lane: candidate, labelSide: 'left', labelWidth, left: barLeft - gap - labelWidth, width: barWidth + gap + labelWidth };
        }
      }
      if (!placed) {
        const labelWidth = Math.max(0, Math.min(natural, total - (barLeft + barWidth + gap)));
        placed = { lane: laneEnds.length, labelSide: 'right', labelWidth, left: barLeft, width: barWidth + (labelWidth > 0 ? gap + labelWidth : 0) };
      }
    }
    laneEnds[placed.lane] = placed.left + placed.width + 4;
    bars.push({ trip, barLeft, barWidth, mode, ...placed });
  }
  return bars;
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
