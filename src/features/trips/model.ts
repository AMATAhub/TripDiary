/** 내 여행 목록의 순수 로직: 필터·검색·정렬. 내 여행은 예정·여행 중인 여행만 보여요(지난 여행은 다이어리 책장). */
import { findCity } from '@/domain/countries';
import { tripStatus } from '@/domain/trip';
import { type Trip, type TripStatus } from '@/domain/types';

export type TripFilter = 'all' | 'upcoming' | 'ongoing' | 'archived';

/** 보관 칩은 보관한 예정·여행 중 여행이 있을 때만 보여요 (화면이 정해요) */
export const FILTERS: readonly { value: TripFilter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'upcoming', label: '예정' },
  { value: 'ongoing', label: '여행 중' },
  { value: 'archived', label: '보관' },
];

/** 잘못된 값과 예전 값(`past` — 지금은 다이어리로 옮겨 가요)은 전체 */
export function parseFilter(value: string | null): TripFilter {
  return FILTERS.some((item) => item.value === value) ? (value as TripFilter) : 'all';
}

/** 보관 여부와 상관없는 시기: 예정 · 여행 중 · 지난 */
export type TripTiming = Exclude<TripStatus, 'archived'>;

export function tripTiming(trip: Trip, now: Date): TripTiming {
  return tripStatus(trip.archived ? { ...trip, archived: false } : trip, now) as TripTiming;
}

export interface TripEntry {
  trip: Trip;
  status: TripStatus;
  /** 보관 여부와 상관없는 시기 (지난 여행은 내 여행 목록에 없어요) */
  timing: TripTiming;
  /** 검색용으로 미리 정규화해 둔 글 (이름·도시·나라·도시 영문명) */
  haystack: string;
}

export function normalizeText(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g, ' ').trim();
}

export function haystackOf(trip: Trip): string {
  const parts = [trip.name, trip.lodging?.name ?? '', ...trip.destinations.flatMap((dest) => [dest.city, dest.country, findCity(dest.city)?.en ?? ''])];
  return normalizeText(parts.join(' '));
}

/** 검색어를 공백으로 나눈 단어가 모두 들어 있으면 맞아요 (내 여행·다이어리 책장이 같은 규칙) */
export function queryWords(query: string): string[] {
  return normalizeText(query).split(' ').filter(Boolean);
}

export function matchesWords(haystack: string, words: readonly string[]): boolean {
  return words.every((word) => haystack.includes(word));
}

export function toEntries(trips: readonly Trip[], now: Date): TripEntry[] {
  return trips.map((trip) => ({ trip, status: tripStatus(trip, now), timing: tripTiming(trip, now), haystack: haystackOf(trip) }));
}

const ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, past: 2, archived: 3 };

/** 여행 중 → 다가오는 순 → (보관) 다가오는 순 */
export function sortEntries(entries: readonly TripEntry[]): TripEntry[] {
  return [...entries].sort((a, b) => {
    if (a.status !== b.status) return ORDER[a.status] - ORDER[b.status];
    if (a.timing !== 'past' && b.timing !== 'past') return a.trip.startDate.localeCompare(b.trip.startDate);
    return b.trip.endDate.localeCompare(a.trip.endDate);
  });
}

export interface TripCounts extends Record<TripFilter, number> {
  /** 다이어리 책장에 있는 지난 여행 수 (보관한 지난 여행 포함) */
  past: number;
}

export function countByFilter(entries: readonly TripEntry[]): TripCounts {
  const counts: TripCounts = { all: 0, upcoming: 0, ongoing: 0, archived: 0, past: 0 };
  for (const { status, timing } of entries) {
    if (timing === 'past') counts.past += 1;
    else if (status === 'archived') counts.archived += 1;
    else {
      counts[timing] += 1;
      counts.all += 1;
    }
  }
  return counts;
}

/** 필터와 검색어로 걸러서 정렬해요. 지난 여행은 어떤 필터에도 들어오지 않아요. */
export function applyFilter(entries: readonly TripEntry[], filter: TripFilter, query: string): TripEntry[] {
  const words = queryWords(query);
  const matched = entries.filter(({ status, timing, haystack }) => {
    if (timing === 'past') return false;
    if (filter === 'all' ? status === 'archived' : status !== filter) return false;
    return matchesWords(haystack, words);
  });
  return sortEntries(matched);
}

/** 쿼리에서 몇 개를 빼고 남은 것을 `?…`로 (없으면 빈 글자) */
function restQuery(params: URLSearchParams, drop: readonly string[]): string {
  const next = new URLSearchParams(params);
  drop.forEach((key) => next.delete(key));
  const text = next.toString();
  return text ? `?${text}` : '';
}

/**
 * 예전 주소를 다이어리로 바꿔 보내요(replace). 아니면 null.
 * - `/trips?filter=past` → `/diary` (여행 기록을 기다리지 않아요)
 * - `/trips?trip=<지난 여행>` → `/diary?trip=<id>`
 * - `/trips?filter=archived`인데 보관한 여행이 모두 지난 여행 → `/diary` (보관한 여행 칸)
 * 다른 쿼리(debug·q 등)는 그대로 넘겨요. `trips`가 null이면(불러오는 중) 기록이 필요 없는 규칙만 봐요.
 */
export function legacyTripsRedirect(params: URLSearchParams, trips: readonly Trip[] | null, now: Date): string | null {
  const filter = params.get('filter');
  if (filter === 'past') return `/diary${restQuery(params, ['filter'])}`;
  if (!trips) return null;
  const id = params.get('trip');
  const focused = id ? trips.find((trip) => trip.id === id) : undefined;
  if (focused && tripTiming(focused, now) === 'past') return `/diary${restQuery(params, ['filter', 'q'])}`;
  if (filter === 'archived') {
    const archived = trips.filter((trip) => trip.archived);
    if (archived.length > 0 && archived.every((trip) => tripTiming(trip, now) === 'past')) return `/diary${restQuery(params, ['filter'])}`;
  }
  return null;
}
