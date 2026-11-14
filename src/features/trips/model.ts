/** 내 여행 목록의 순수 로직: 필터·검색·정렬 */
import { findCity } from '@/domain/countries';
import { tripStatus } from '@/domain/trip';
import { type Trip, type TripStatus } from '@/domain/types';

export type TripFilter = 'all' | 'upcoming' | 'ongoing' | 'past' | 'archived';

export const FILTERS: readonly { value: TripFilter; label: string }[] = [
  { value: 'all', label: '전체' },
  { value: 'upcoming', label: '예정' },
  { value: 'ongoing', label: '여행 중' },
  { value: 'past', label: '지난' },
  { value: 'archived', label: '보관' },
];

export function parseFilter(value: string | null): TripFilter {
  return FILTERS.some((item) => item.value === value) ? (value as TripFilter) : 'all';
}

export interface TripEntry {
  trip: Trip;
  status: TripStatus;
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

export function toEntries(trips: readonly Trip[], now: Date): TripEntry[] {
  return trips.map((trip) => ({ trip, status: tripStatus(trip, now), haystack: haystackOf(trip) }));
}

const ORDER: Record<TripStatus, number> = { ongoing: 0, upcoming: 1, past: 2, archived: 3 };

/** 여행 중 → 다가오는 순 → 최근에 다녀온 순 → 보관 */
export function sortEntries(entries: readonly TripEntry[]): TripEntry[] {
  return [...entries].sort((a, b) => {
    if (a.status !== b.status) return ORDER[a.status] - ORDER[b.status];
    if (a.status === 'upcoming' || a.status === 'ongoing') return a.trip.startDate.localeCompare(b.trip.startDate);
    return b.trip.endDate.localeCompare(a.trip.endDate);
  });
}

export function countByFilter(entries: readonly TripEntry[]): Record<TripFilter, number> {
  const counts: Record<TripFilter, number> = { all: 0, upcoming: 0, ongoing: 0, past: 0, archived: 0 };
  for (const { status } of entries) {
    counts[status] += 1;
    if (status !== 'archived') counts.all += 1;
  }
  return counts;
}

/** 필터와 검색어(공백으로 나눈 단어가 모두 들어 있어야 해요)로 걸러서 정렬해요 */
export function applyFilter(entries: readonly TripEntry[], filter: TripFilter, query: string): TripEntry[] {
  const words = normalizeText(query).split(' ').filter(Boolean);
  const matched = entries.filter(({ status, haystack }) => {
    if (filter === 'all' ? status === 'archived' : status !== filter) return false;
    return words.every((word) => haystack.includes(word));
  });
  return sortEntries(matched);
}
