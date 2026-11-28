/**
 * 여행 상태·정렬·홈 화면 계산·통계. 전부 순수 함수예요.
 * "오늘"은 항상 인자로 받아요 (호출하는 쪽이 여행지 시간대로 계산해 넘겨요).
 */
import {
  type LocalDate,
  addMonths,
  countDays,
  dateInTimeZone,
  daysInMonth,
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

// ───────────────────────── 홈 캘린더 (기간 타임라인: 2~6개월) ─────────────────────────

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

/** 타임라인 폭(px)에 맞는 보이는 달 수: 달 칸이 최소 `minColumn`px 이상이 되게 2~6개월 (폭을 모르면 2) */
export function visibleMonthCount(trackWidth: number, minColumn = 130): number {
  if (!Number.isFinite(trackWidth) || trackWidth <= 0) return 2;
  return Math.min(6, Math.max(2, Math.floor(trackWidth / minColumn)));
}

/** 오늘 달을 둘째 칸에 두는 창의 첫 달(보이는 달 수와 상관없이 같아요) */
export function defaultTimelineStart(today: LocalDate): LocalDate {
  return startOfMonth(addMonths(today, -1));
}

export interface TimelineChip {
  trip: Trip;
  /** 겹침을 피하는 계단 줄 번호 (0부터) */
  lane: number;
  /** 칩의 왼쪽 위치(px) — 실제 시작일 기준 (끝나는 달 칸 안에 최소 폭이 들어가게만 당기고, 시작하는 달 칸보다 앞으로는 가지 않아요) */
  left: number;
  /** 이 칩이 쓸 수 있는 최대 가로(px): min(같은 줄의 다음 칩, 끝나는 달 칸의 오른쪽 경계) − 간격. 실제 폭은 `min(내용 폭, maxWidth)`예요. */
  maxWidth: number;
  /** 칩 오른쪽 끝이 넘으면 안 되는 위치(px): 여행이 끝나는 달 칸의 끝 − 간격 (창 밖에서 끝나면 오른쪽 끝) */
  limit: number;
  /** 내용(썸네일+이름+날짜)의 자연 폭 추정(px) */
  natural: number;
  /** 예상 실제 폭(px) = min(natural, maxWidth) */
  width: number;
  /** 썸네일을 보일 만큼 넓은지 (좁으면 썸네일부터 숨겨요) */
  showThumb: boolean;
}

export interface TimelineOptions {
  /** 타임라인 가로 길이(px) */
  width: number;
  /** 이름·날짜 글자의 예상 길이(px) */
  measure: (trip: Trip) => { name: number; date: number };
  /** 같은 줄 칩 사이 간격(px) */
  gap?: number;
  /** 칩 최소 폭(px) — 이보다 좁아지지 않아요 */
  minWidth?: number;
  /** 한 줄에 겹쳐 줄여 넣어도 되는 최소 폭(px). 이보다 줄여야 하면 아래 줄로 내려요 */
  comfortWidth?: number;
  /** 칩 최대 폭(px) */
  maxNatural?: number;
  /** 좌우 안쪽 여백 합, 썸네일(28)+간격(8), 썸네일을 보이려면 필요한 칩 폭 */
  padding?: number;
  thumb?: number;
  thumbMinWidth?: number;
}

/** 글자 폭 추정(px): 한글·전각은 글자 크기만큼, 영문·숫자는 약 0.58배. 넘치면 CSS 말줄임이 마무리해요. */
export function estimateTextWidth(text: string, size: number, bold = false): number {
  let total = 0;
  for (const char of text) total += (char.codePointAt(0) ?? 0) >= 0x1100 ? size * 1.02 : char === ' ' ? size * 0.32 : size * 0.58;
  return Math.ceil(total * (bold ? 1.06 : 1));
}

/** 창의 몇째 달 칸인지 (창 앞이면 음수, 뒤면 달 수 이상) */
function monthColumn(window: TimelineWindow, date: LocalDate): number {
  const first = window.months[0];
  const { y, m } = parseDate(date);
  return first ? y * 12 + m - (first.year * 12 + first.month) : 0;
}

/** 날짜의 가로 위치(px). 달 칸은 모두 같은 폭(home.module.css .months)이라, 그 달 칸 안에서 며칠째인지로 정해요. */
function datePosition(window: TimelineWindow, date: LocalDate, total: number): number {
  const { y, m, d } = parseDate(date);
  return ((monthColumn(window, date) + (d - 1) / daysInMonth(y, m)) / Math.max(1, window.months.length)) * total;
}

/**
 * 창과 겹치는 여행을 실제 시작일 위치에 놓고, 가로 길이만 공간에 맞춰요.
 * 자연 폭 = 썸네일+이름+날짜 내용, 실제 폭 = min(자연 폭, 같은 줄 다음 칩까지 − 간격, 끝나는 달 칸의 끝 − 간격).
 * 칩은 여행이 닿지 않는 달 칸으로 넘어가지 않아요(12.2에 끝나는 여행이 1월 칸에 걸치지 않게). 끝나는 달 칸 안에 최소 폭이 안 남으면(한 달짜리 여행은 내용 전체가 안 들어가면)
 * 오른쪽 끝이 그 경계에 닿을 만큼만 왼쪽으로 당기고, 시작하는 달 칸보다 앞으로는 당기지 않아요.
 * 같은 줄 앞 칩을 `comfortWidth`까지 줄여서 들어가면 같은 줄에 두고, 아니면 아래 줄로 내려요.
 */
export function layoutTimeline(trips: readonly Trip[], window: TimelineWindow, options: TimelineOptions): TimelineChip[] {
  const { width: total, measure, gap = 6, minWidth = 64, comfortWidth = 96, maxNatural = 240, padding = 16, thumb = 36, thumbMinWidth = 120 } = options;
  const columns = Math.max(1, window.months.length);
  const columnWidth = total / columns;
  const visible = trips
    .filter((trip) => !trip.archived && rangesOverlap(trip.startDate, trip.endDate, window.start, window.end))
    .sort((a, b) => a.startDate.localeCompare(b.startDate) || a.endDate.localeCompare(b.endDate));
  const chips: TimelineChip[] = [];
  const lastInLane: TimelineChip[] = [];
  for (const trip of visible) {
    const text = measure(trip);
    const natural = Math.min(maxNatural, padding + thumb + Math.max(text.name, text.date));
    const anchor = maxDate(trip.startDate, window.start);
    const startColumn = Math.max(0, monthColumn(window, anchor));
    const endColumn = monthColumn(window, trip.endDate);
    // 창 오른쪽 끝(마지막 달 칸이나 창 밖)에서 끝나면 카드 끝까지, 아니면 끝나는 달 칸의 경계 − 간격까지
    const atEdge = endColumn >= columns - 1;
    const limit = atEdge ? total : (endColumn + 1) * columnWidth - gap;
    // 한 달 안에 끝나는 여행(교토 10.22–25)은 내용 전체가 보이도록 그 달 칸 안에서 당겨요(창 오른쪽 끝 칸이어도). 창 밖으로 이어지거나 오른쪽 끝에서 끝나는 여러 달 여행은 예전처럼 편한 폭(comfortWidth)까지, 달 경계에서 끝나는 여러 달 여행은 최소 폭까지 당겨요 — 시작 달 칸 앞으로는 가지 않아요
    const pull = Math.min(natural, endColumn > columns - 1 ? comfortWidth : startColumn === endColumn ? natural : atEdge ? comfortWidth : minWidth);
    const left = Math.max(startColumn * columnWidth, Math.min(datePosition(window, anchor, total), limit - pull));
    // 앞 칩을 comfortWidth(자연 폭이나 그 칩의 달 경계가 더 작으면 그만큼)까지 줄여 들어가는 첫 줄
    let lane = lastInLane.findIndex((prev) => prev.left + Math.min(prev.natural, comfortWidth, prev.limit - prev.left) + gap <= left);
    if (lane === -1) lane = lastInLane.length;
    const prev = lastInLane[lane];
    if (prev) {
      prev.maxWidth = Math.max(0, Math.min(prev.limit, left - gap) - prev.left);
      prev.width = Math.min(prev.natural, prev.maxWidth);
      prev.showThumb = prev.width >= thumbMinWidth;
    }
    const maxWidth = Math.max(0, limit - left);
    const width = Math.min(natural, maxWidth);
    const chip: TimelineChip = { trip, lane, left, maxWidth, limit, natural, width, showThumb: width >= thumbMinWidth };
    lastInLane[lane] = chip;
    chips.push(chip);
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

/**
 * 다이어리 책장 표지: 고른 표지(`trip.cover`)가 있으면 그대로, 없으면 이 여행 사진 가운데 한 장을 roll(0 이상 1 미만)로 골라요.
 * 화면이 roll을 열 때마다 새로 정해서 책장을 열 때마다 표지가 바뀌어요. 사진이 없으면 undefined(생성 그림).
 */
export function shelfCoverRef(trip: Pick<Trip, 'id' | 'cover'>, photos: readonly PhotoMeta[], roll: number): string | undefined {
  if (trip.cover) return trip.cover;
  const mine = photos.filter((photo) => photo.tripId === trip.id).sort((a, b) => a.id.localeCompare(b.id));
  const pick = mine[Math.min(mine.length - 1, Math.max(0, Math.floor(roll * mine.length)))];
  return pick ? `photo:${pick.id}` : undefined;
}
