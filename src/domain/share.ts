/**
 * 공유 일정: 내 여행 → 공유본(개인 정보 제거) → 다른 사람의 새 여행.
 * 전부 순수 함수예요. 공유본은 남이 쓴 입력이므로 화면에 올리기 전에 sharedItinerarySchema를 거쳐요.
 */
import { type LocalDate, addDays, addMinutes, countDays, diffDays, isValidDate, minutesToTime, timeToMinutes } from './date';
import { estimateTravelMinutes } from './geo';
import {
  LIMITS,
  SHARED_SCHEMA_VERSION,
  type Place,
  type ScheduleItem,
  type SharedItem,
  type SharedItinerary,
  type Trip,
  newId,
  placeSchema,
  sharedItinerarySchema,
  tripSchema,
} from './types';

export interface ShareAuthor {
  id: string;
  name: string;
}

export interface ShareOptions {
  token: string;
  visibility: SharedItinerary['visibility'];
  /** 장소 메모를 공유본에 넣을지. 기본은 넣지 않아요. */
  includeNotes: boolean;
  now: Date;
}

export type ShareResult = { ok: true; shared: SharedItinerary } | { ok: false; reason: 'sample' | 'empty' };

/** 공유 일정 주소에 쓰는 토큰 모양 */
const TOKEN_PATTERN = /^[A-Za-z0-9_-]{4,120}$/;
const TRIP_ID_PATTERN = /^[A-Za-z0-9_-]{1,80}$/;
const TOKEN_ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

/** 추측하기 어려운 공유 토큰 (12자) */
export function newShareToken(): string {
  const bytes = new Uint8Array(12);
  if (typeof crypto !== 'undefined' && 'getRandomValues' in crypto) {
    crypto.getRandomValues(bytes);
  } else {
    for (let i = 0; i < bytes.length; i += 1) bytes[i] = Math.floor(Math.random() * 256);
  }
  return Array.from(bytes, (byte) => TOKEN_ALPHABET[byte % TOKEN_ALPHABET.length]).join('');
}

export type ParsedShareToken = { kind: 'token'; token: string } | { kind: 'preview'; tripId: string };

/** 주소의 :token 값을 해석해요. `preview:<tripId>`는 공개하지 않는 미리보기예요. 모양이 틀리면 null. */
export function parseShareToken(raw: string | undefined): ParsedShareToken | null {
  if (!raw) return null;
  if (raw.startsWith('preview:')) {
    const tripId = raw.slice('preview:'.length);
    return TRIP_ID_PATTERN.test(tripId) ? { kind: 'preview', tripId } : null;
  }
  return TOKEN_PATTERN.test(raw) ? { kind: 'token', token: raw } : null;
}

/** http: / https: 주소만 통과시켜요. 그 밖(javascript:, data: …)은 null. */
export function safeHttpUrl(value: string | undefined | null): string | null {
  if (!value) return null;
  try {
    const url = new URL(value);
    return url.protocol === 'http:' || url.protocol === 'https:' ? url.href : null;
  } catch {
    return null;
  }
}

function clip(text: string, max: number): string {
  return text.length > max ? text.slice(0, max) : text;
}

/** 공유본에 넣어도 되는 대표 이미지만 남겨요. 내 사진(photo:)은 비공개예요. */
function publicCover(cover: string | undefined): string | undefined {
  return cover && (cover.startsWith('asset:') || cover.startsWith('art:')) ? cover : undefined;
}

/** 공유본에 들어가지 않는 장소인지: 숙소 분류이거나 사용자가 "공유에서 빼기"를 켰어요. */
export function isShareExcluded(place: Pick<Place, 'category' | 'shareExclude'>): boolean {
  return place.category === '숙소' || place.shareExclude === true;
}

/** 일정에 올라 있지만 "공유에서 빼기"로 공유본에서 빠지는 장소 (내놓기 미리보기의 "공개되지 않아요"에 보여 줘요) */
export function shareExcludedPlaces(trip: Pick<Trip, 'places' | 'schedule'>): Place[] {
  const scheduled = new Set(trip.schedule.map((item) => item.placeId));
  return trip.places.filter((place) => place.shareExclude === true && scheduled.has(place.id));
}

/**
 * 내 여행을 공유본으로 바꿔요.
 * 빠지는 것: 사진(사진 메모 포함), 동행자, 예산, 숙소, 방문 기록, 날짜별 감상, 정확한 날짜(달만 남아요), 숙소 분류 장소,
 * "공유에서 빼기"를 켠 장소와 그 일정.
 * 메모는 includeNotes일 때만. 샘플 여행과 일정이 없는 여행은 공유할 수 없어요.
 */
export function tripToShared(trip: Trip, author: ShareAuthor, options: ShareOptions): ShareResult {
  if (trip.isSample) return { ok: false, reason: 'sample' };
  const sorted = [...trip.schedule].sort((a, b) => (a.date === b.date ? a.start.localeCompare(b.start) : a.date.localeCompare(b.date)));
  const items: SharedItem[] = [];
  for (const item of sorted) {
    const place = trip.places.find((candidate) => candidate.id === item.placeId);
    if (!place || isShareExcluded(place)) continue;
    const day = diffDays(trip.startDate, item.date) + 1;
    if (day < 1 || day > LIMITS.maxTripDays) continue;
    items.push({
      day,
      start: item.start,
      name: clip(place.name, LIMITS.placeName),
      category: place.category,
      stayMinutes: place.stayMinutes,
      lat: place.lat,
      lng: place.lng,
      note: options.includeNotes ? clip(place.note, 300) : '',
    });
  }
  if (items.length === 0) return { ok: false, reason: 'empty' };

  const shared: SharedItinerary = {
    schemaVersion: SHARED_SCHEMA_VERSION,
    token: options.token,
    title: clip(trip.name, LIMITS.tripName),
    author: { id: clip(author.id, 80), name: clip(author.name, 40) },
    destinations: trip.destinations.map((destination) => ({ ...destination })),
    timezone: trip.timezone,
    month: trip.startDate.slice(0, 7),
    days: Math.min(LIMITS.maxTripDays, Math.max(1, countDays(trip.startDate, trip.endDate))),
    companionStyle: trip.companionStyle,
    themes: [...trip.themes],
    cover: publicCover(trip.cover),
    visibility: options.visibility,
    origin: trip.origin ? { ...trip.origin } : undefined,
    items,
    copies: 0,
    isSample: false,
    createdAt: options.now.toISOString(),
  };
  return { ok: true, shared };
}

/** 공유본을 내 여행으로 복사해요. 모든 id는 새로 만들고, 날짜는 고른 시작일부터 이어서 놓아요. */
const HALF_HOUR = 30;

/** 기본 하루 활동 시간을 넓혀 일정의 가장 이른 시작과 가장 늦은 끝을 30분 단위로 덮어요 (좁히지는 않아요). */
function dayRangeFor(schedule: readonly Pick<ScheduleItem, 'start' | 'end'>[], defaultStart: string, defaultEnd: string): { dayStart: string; dayEnd: string } {
  let start = timeToMinutes(defaultStart);
  let end = timeToMinutes(defaultEnd);
  for (const item of schedule) {
    start = Math.min(start, Math.floor(timeToMinutes(item.start) / HALF_HOUR) * HALF_HOUR);
    end = Math.max(end, Math.ceil(timeToMinutes(item.end) / HALF_HOUR) * HALF_HOUR);
  }
  return { dayStart: minutesToTime(Math.max(0, start)), dayEnd: minutesToTime(Math.min(23 * 60 + 59, end)) };
}

export function sharedToTrip(shared: SharedItinerary, startDate: LocalDate, now: Date): Trip {
  if (!isValidDate(startDate)) throw new Error('올바른 시작일이 아니에요');
  const stamp = now.toISOString();
  const days = Math.max(1, shared.days, ...shared.items.map((item) => item.day));
  const endDate = addDays(startDate, days - 1);
  const defaultDayStart = '09:00';
  const defaultDayEnd = '21:00';

  const places: Place[] = [];
  const placeKeys = new Map<string, string>();
  const schedule: ScheduleItem[] = [];

  const ordered = shared.items
    .map((item, index) => ({ item, index }))
    .sort((a, b) => a.item.day - b.item.day || a.index - b.index);

  let previous: { day: number; end: string; lat?: number; lng?: number } | null = null;
  for (const { item } of ordered) {
    const key = `${item.name}|${item.lat ?? ''}|${item.lng ?? ''}`;
    let placeId = placeKeys.get(key);
    if (!placeId) {
      placeId = newId('pl');
      placeKeys.set(key, placeId);
      places.push(
        placeSchema.parse({
          id: placeId,
          name: item.name,
          city: clip(shared.destinations[0]?.city ?? '', LIMITS.city),
          lat: item.lat,
          lng: item.lng,
          category: item.category,
          stayMinutes: item.stayMinutes,
          priority: 2,
          hoursVerified: false,
          note: item.note,
          source: 'shared',
          updatedAt: stamp,
        }),
      );
    }
    const sameDay = previous !== null && previous.day === item.day ? previous : null;
    const travel = sameDay && sameDay.lat !== undefined && item.lat !== undefined ? (estimateTravelMinutes(sameDay as { lat: number; lng: number }, item as { lat: number; lng: number }) ?? 0) : 0;
    const start = item.start ?? (sameDay ? addMinutes(sameDay.end, travel) : defaultDayStart);
    const end = addMinutes(start, item.stayMinutes);
    schedule.push({
      id: newId('sc'),
      placeId,
      date: addDays(startDate, item.day - 1),
      start,
      end,
      fixed: false,
      travelMinutes: sameDay ? travel : 0,
      travelSource: 'estimated',
      updatedAt: stamp,
    });
    previous = { day: item.day, end, lat: item.lat, lng: item.lng };
  }

  const { dayStart, dayEnd } = dayRangeFor(schedule, defaultDayStart, defaultDayEnd);

  const trip: Trip = {
    id: newId('trip'),
    name: clip(`${shared.title} · 나의 여행`, LIMITS.tripName),
    destinations: shared.destinations.map((destination) => ({ ...destination })),
    startDate,
    endDate,
    timezone: shared.timezone,
    cover: shared.cover,
    companionStyle: shared.companionStyle,
    themes: [...shared.themes],
    companions: [],
    dayStart,
    dayEnd,
    archived: false,
    isSample: false,
    origin: { token: shared.token, title: clip(shared.title, LIMITS.tripName), author: clip(shared.author.name, 40) },
    places,
    schedule,
    visits: [],
    notes: [],
    rev: 0,
    createdAt: stamp,
    updatedAt: stamp,
  };
  return tripSchema.parse(trip);
}

// ───────────── 목록 거르기·정렬 ─────────────

export type DaysRange = 'any' | 'short' | 'medium' | 'long';
export type SharedSort = 'recent' | 'copies' | 'short';

export const DAYS_RANGE_LABEL: Record<DaysRange, string> = {
  any: '모든 일수',
  short: '주말 1–3일',
  medium: '1주 4–7일',
  long: '2주 이상',
};
export const SHARED_SORT_LABEL: Record<SharedSort, string> = {
  recent: '최신',
  copies: '복사 많은 순',
  short: '짧은 일정순',
};

export interface SharedFilter {
  query: string;
  /** 1~12, 없으면 전체 */
  month: number | null;
  style: string | null;
  days: DaysRange;
}

export const EMPTY_FILTER: SharedFilter = { query: '', month: null, style: null, days: 'any' };

function normalize(text: string): string {
  return text.normalize('NFKC').toLocaleLowerCase('ko-KR');
}

function inRange(days: number, range: DaysRange): boolean {
  if (range === 'short') return days <= 3;
  if (range === 'medium') return days >= 4 && days <= 7;
  if (range === 'long') return days >= 8;
  return true;
}

export function filterShared(list: readonly SharedItinerary[], filter: SharedFilter): SharedItinerary[] {
  const query = normalize(filter.query.trim());
  return list.filter((shared) => {
    if (filter.month !== null && Number(shared.month.slice(5, 7)) !== filter.month) return false;
    if (filter.style !== null && !shared.themes.includes(filter.style)) return false;
    if (!inRange(shared.days, filter.days)) return false;
    if (query) {
      const haystack = normalize([shared.title, ...shared.destinations.flatMap((d) => [d.city, d.country])].join(' '));
      if (!haystack.includes(query)) return false;
    }
    return true;
  });
}

export function sortShared(list: readonly SharedItinerary[], sort: SharedSort): SharedItinerary[] {
  const byRecent = (a: SharedItinerary, b: SharedItinerary) => b.createdAt.localeCompare(a.createdAt) || a.token.localeCompare(b.token);
  const compare =
    sort === 'copies'
      ? (a: SharedItinerary, b: SharedItinerary) => b.copies - a.copies || byRecent(a, b)
      : sort === 'short'
        ? (a: SharedItinerary, b: SharedItinerary) => a.days - b.days || byRecent(a, b)
        : byRecent;
  return [...list].sort(compare);
}

/** 목록에 나온 스타일 태그 (가나다순) */
export function sharedStyles(list: readonly SharedItinerary[]): string[] {
  return [...new Set(list.flatMap((shared) => shared.themes))].sort((a, b) => a.localeCompare(b, 'ko'));
}

export function isBlocked(shared: Pick<SharedItinerary, 'author'>, blocked: readonly { id: string }[]): boolean {
  return blocked.some((entry) => entry.id === shared.author.id);
}

// ───────────── 표시용 도우미 ─────────────

export function groupByDay(shared: Pick<SharedItinerary, 'items' | 'days'>): { day: number; items: SharedItem[] }[] {
  const days = new Map<number, SharedItem[]>();
  for (const item of shared.items) days.set(item.day, [...(days.get(item.day) ?? []), item]);
  const last = Math.max(shared.days, ...days.keys());
  return Array.from({ length: last }, (_, index) => {
    return { day: index + 1, items: days.get(index + 1) ?? [] };
  });
}

export function sharedPlace(shared: Pick<SharedItinerary, 'destinations'>): string {
  const first = shared.destinations[0];
  if (!first) return '';
  return first.country && first.country !== first.city ? `${first.city}, ${first.country}` : first.city;
}

/** 시작 시각 없이 순서만 있는 항목을 위해 하루의 대략적인 끝 시각 (미리보기용) */
export function itemEnd(item: SharedItem): string | null {
  if (!item.start) return null;
  return minutesToTime(timeToMinutes(item.start) + item.stayMinutes);
}

/** 공유 일정을 검증해요. 남이 쓴 값이므로 화면에 올리기 전에 반드시 통과시켜요. */
export function parseShared(value: unknown): SharedItinerary | null {
  const result = sharedItinerarySchema.safeParse(value);
  return result.success ? result.data : null;
}
