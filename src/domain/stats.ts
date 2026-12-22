/**
 * 통계 화면용 계산. 샘플·보관 여행은 빠져요. React 없는 순수 함수예요.
 * 기본 숫자는 @/domain/trip(travelStats 등)을 그대로 쓰고, 여기엔 화면에 필요한 가공만 둬요.
 */
import { addDays, countDays, formatDate, parseDate } from './date';
import { travelDaysByYear, travelStats, tripToday, type CountryInfo } from './trip';
import type { PhotoMeta, Trip } from './types';

/** 통계에 들어가는 여행: 샘플·보관 제외 */
export function countedTrips(trips: readonly Trip[]): Trip[] {
  return trips.filter((trip) => !trip.isSample && !trip.archived);
}

/** 여행이 있는데 전부 샘플이면 true ("샘플 여행은 통계에서 빠져요" 안내용) */
export function onlySamples(trips: readonly Trip[]): boolean {
  return trips.length > 0 && trips.every((trip) => trip.isSample);
}

export interface Headline {
  travelDays: number;
  countriesVisited: number;
  tripsDone: number;
  tripsPlanned: number;
  placesSaved: number;
  photos: number;
}

export function headline(trips: readonly Trip[], photos: readonly PhotoMeta[], now: Date): Headline {
  const stats = travelStats(trips, now);
  return {
    travelDays: stats.travelDays,
    countriesVisited: stats.countriesVisited,
    tripsDone: stats.tripsDone,
    tripsPlanned: stats.tripsPlanned,
    placesSaved: stats.placesSaved,
    photos: photoCountsByTrip(trips, photos).reduce((sum, row) => sum + row.count, 0),
  };
}

export interface TripPhotoCount {
  tripId: string;
  name: string;
  count: number;
}

/** 통계에 들어가는 여행의 사진 수 (많은 순, 같으면 이름 순). 사진이 없는 여행은 빼요. */
export function photoCountsByTrip(trips: readonly Trip[], photos: readonly PhotoMeta[]): TripPhotoCount[] {
  const counted = new Map(countedTrips(trips).map((trip) => [trip.id, trip.name] as const));
  const counts = new Map<string, number>();
  for (const photo of photos) {
    if (counted.has(photo.tripId)) counts.set(photo.tripId, (counts.get(photo.tripId) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([tripId, count]) => ({ tripId, name: counted.get(tripId) ?? '', count }))
    .sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ko'));
}

export function topTripsByPhotos(trips: readonly Trip[], photos: readonly PhotoMeta[], limit = 5): TripPhotoCount[] {
  return photoCountsByTrip(trips, photos).slice(0, limit);
}

/**
 * 막대그래프용 연도별 여행 일수. 첫 해와 마지막 해 사이의 빈 해는 0으로 채우고,
 * 최근 maxYears개만 보여요. 기록이 없으면 올해까지 3개 해를 0으로 줘서 빈 틀을 그려요.
 */
export function yearSeries(trips: readonly Trip[], now: Date, currentYear: number, maxYears = 8): { year: number; days: number }[] {
  const rows = travelDaysByYear(trips, now);
  if (rows.length === 0) return [currentYear - 2, currentYear - 1, currentYear].map((year) => ({ year, days: 0 }));
  const byYear = new Map(rows.map((row) => [row.year, row.days] as const));
  const first = rows[0]?.year ?? currentYear;
  const last = rows[rows.length - 1]?.year ?? currentYear;
  const series: { year: number; days: number }[] = [];
  for (let year = first; year <= last; year += 1) series.push({ year, days: byYear.get(year) ?? 0 });
  return series.slice(-maxYears);
}

/** 해마다 아직 오지 않은 여행 날 수 (예정·여행 중인 여행의 내일 이후). 샘플·보관 제외, 해를 넘기면 나눠요 */
export function plannedDaysByYear(trips: readonly Trip[], now: Date): { year: number; days: number }[] {
  const byYear = new Map<number, number>();
  for (const trip of countedTrips(trips)) {
    const tomorrow = addDays(tripToday(trip, now), 1);
    let cursor = trip.startDate > tomorrow ? trip.startDate : tomorrow;
    while (cursor <= trip.endDate) {
      const { y } = parseDate(cursor);
      const yearEnd = formatDate({ y, m: 12, d: 31 });
      const segmentEnd = yearEnd < trip.endDate ? yearEnd : trip.endDate;
      byYear.set(y, (byYear.get(y) ?? 0) + countDays(cursor, segmentEnd));
      cursor = formatDate({ y: y + 1, m: 1, d: 1 });
    }
  }
  return [...byYear.entries()].map(([year, days]) => ({ year, days })).sort((a, b) => a.year - b.year);
}

/** 막대그래프용: 다녀온 날(days)과 계획한 날(planned)을 해마다 함께. 빈 해는 0, 최근 maxYears개 */
export function yearSeriesWithPlan(trips: readonly Trip[], now: Date, currentYear: number, maxYears = 8): { year: number; days: number; planned: number }[] {
  const done = new Map(travelDaysByYear(trips, now).map((row) => [row.year, row.days] as const));
  const planned = new Map(plannedDaysByYear(trips, now).map((row) => [row.year, row.days] as const));
  const years = [...done.keys(), ...planned.keys()];
  if (years.length === 0) return [currentYear - 2, currentYear - 1, currentYear].map((year) => ({ year, days: 0, planned: 0 }));
  const first = Math.min(...years, currentYear);
  const last = Math.max(...years);
  const series: { year: number; days: number; planned: number }[] = [];
  for (let year = first; year <= last; year += 1) series.push({ year, days: done.get(year) ?? 0, planned: planned.get(year) ?? 0 });
  return series.slice(-maxYears);
}

/** 막대 길이(%). 값이 있으면 눈에 보이도록 최소 4%. */
export function barPercent(value: number, max: number): number {
  if (value <= 0 || max <= 0) return 0;
  return Math.max(4, Math.min(100, (value / max) * 100));
}

/** 나라 목록: 다녀온 곳은 최근 순, 계획은 가까운 순으로 뒤에 */
export function sortCountries(countries: readonly CountryInfo[]): CountryInfo[] {
  const visited = countries.filter((country) => country.status === 'visited').sort((a, b) => b.month.localeCompare(a.month) || a.name.localeCompare(b.name, 'ko'));
  const planned = countries.filter((country) => country.status === 'planned').sort((a, b) => a.month.localeCompare(b.month) || a.name.localeCompare(b.name, 'ko'));
  return [...visited, ...planned];
}

/** "2026-11" → "2026년 11월" */
export function formatYearMonth(month: string): string {
  const [year, m] = month.split('-');
  return year && m ? `${year}년 ${Number(m)}월` : '';
}

/** 통계 "전체 ▾"에서 고를 수 있는 해: 통계에 들어가는 여행이 걸친 해, 최근 해부터 */
export function tripYears(trips: readonly Trip[]): number[] {
  const years = new Set<number>();
  for (const trip of countedTrips(trips)) {
    const start = parseDate(trip.startDate).y;
    const end = parseDate(trip.endDate).y;
    for (let year = start; year <= end; year += 1) years.add(year);
  }
  return [...years].sort((a, b) => b - a);
}

/** 그 해에 걸친 여행만 (null이면 전부). 해를 넘는 여행은 두 해 모두에 들어가요 */
export function tripsInYear<T extends Pick<Trip, 'startDate' | 'endDate'>>(trips: readonly T[], year: number | null): T[] {
  if (year === null) return [...trips];
  return trips.filter((trip) => parseDate(trip.startDate).y <= year && parseDate(trip.endDate).y >= year);
}
