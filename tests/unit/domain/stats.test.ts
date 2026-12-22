import { describe, expect, it } from 'vitest';
import { barPercent, countedTrips, formatYearMonth, headline, onlySamples, photoCountsByTrip, plannedDaysByYear, sortCountries, topTripsByPhotos, tripYears, tripsInYear, yearSeries, yearSeriesWithPlan } from '@/domain/stats';
import { type PhotoMeta, type Trip, photoMetaSchema, tripSchema } from '@/domain/types';
import type { CountryInfo } from '@/domain/trip';

const STAMP = '2026-01-01T00:00:00.000Z';
const NOW = new Date('2026-11-14T03:00:00Z');

function trip(id: string, startDate: string, endDate: string, extra: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id,
    name: `여행 ${id}`,
    destinations: [{ city: '도쿄', country: '일본', countryCode: '392' }],
    startDate,
    endDate,
    timezone: 'Asia/Seoul',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...extra,
  });
}
function photo(id: string, tripId: string): PhotoMeta {
  return photoMetaSchema.parse({ id, tripId, fileName: `${id}.jpg`, createdAt: STAMP });
}

describe('countedTrips / onlySamples', () => {
  it('샘플과 보관 여행을 빼요', () => {
    const list = [trip('a', '2026-01-01', '2026-01-03'), trip('s', '2026-01-01', '2026-01-03', { isSample: true }), trip('z', '2026-01-01', '2026-01-03', { archived: true })];
    expect(countedTrips(list).map((t) => t.id)).toEqual(['a']);
  });
  it('전부 샘플일 때만 true, 여행이 없으면 false', () => {
    expect(onlySamples([])).toBe(false);
    expect(onlySamples([trip('s', '2026-01-01', '2026-01-02', { isSample: true })])).toBe(true);
    expect(onlySamples([trip('s', '2026-01-01', '2026-01-02', { isSample: true }), trip('a', '2026-01-01', '2026-01-02')])).toBe(false);
  });
});

describe('headline', () => {
  const trips = [
    trip('a', '2026-01-10', '2026-01-14', { places: [{ id: 'p', name: '장소', category: '카페', updatedAt: STAMP }] as never }),
    trip('b', '2026-12-20', '2026-12-24'),
    trip('s', '2026-01-01', '2026-01-09', { isSample: true }),
  ];
  it('0이어도 숫자를 줘요', () => {
    expect(headline([], [], NOW)).toEqual({ travelDays: 0, countriesVisited: 0, tripsDone: 0, tripsPlanned: 0, placesSaved: 0, photos: 0 });
  });
  it('샘플을 빼고 세요', () => {
    const result = headline(trips, [photo('1', 'a'), photo('2', 'a'), photo('3', 's')], NOW);
    expect(result).toEqual({ travelDays: 5, countriesVisited: 1, tripsDone: 1, tripsPlanned: 1, placesSaved: 1, photos: 2 });
  });
});

describe('photos', () => {
  const trips = [trip('a', '2026-01-01', '2026-01-02'), trip('b', '2026-02-01', '2026-02-02'), trip('c', '2026-03-01', '2026-03-02')];
  const photos = [photo('1', 'b'), photo('2', 'b'), photo('3', 'a'), photo('4', 'a'), photo('5', 'c'), photo('6', 'gone')];
  it('많은 순, 같으면 이름 순, 없는 여행은 제외', () => {
    expect(photoCountsByTrip(trips, photos).map((row) => [row.tripId, row.count])).toEqual([['a', 2], ['b', 2], ['c', 1]]);
  });
  it('상위 N개', () => {
    expect(topTripsByPhotos(trips, photos, 2)).toHaveLength(2);
  });
});

describe('yearSeries', () => {
  it('기록이 없으면 올해까지 0인 3개 해', () => {
    expect(yearSeries([], NOW, 2026)).toEqual([{ year: 2024, days: 0 }, { year: 2025, days: 0 }, { year: 2026, days: 0 }]);
  });
  it('빈 해를 0으로 채우고 해를 넘기는 여행은 나눠요', () => {
    const series = yearSeries([trip('a', '2023-12-30', '2024-01-02'), trip('b', '2026-01-01', '2026-01-03')], NOW, 2026);
    expect(series).toEqual([{ year: 2023, days: 2 }, { year: 2024, days: 2 }, { year: 2025, days: 0 }, { year: 2026, days: 3 }]);
  });
  it('최근 maxYears개만', () => {
    const list = [trip('a', '2010-01-01', '2010-01-01'), trip('b', '2026-01-01', '2026-01-01')];
    expect(yearSeries(list, NOW, 2026, 5).map((row) => row.year)).toEqual([2022, 2023, 2024, 2025, 2026]);
  });
});

describe('plannedDaysByYear · yearSeriesWithPlan', () => {
  // NOW = 2026-11-14 12:00 (서울)
  it('아직 오지 않은 날만 해마다 세요 (여행 중이면 내일부터, 해를 넘기면 나눠요)', () => {
    const list = [trip('on', '2026-11-13', '2026-11-16'), trip('next', '2026-12-30', '2027-01-02'), trip('past', '2026-01-01', '2026-01-03')];
    expect(plannedDaysByYear(list, NOW)).toEqual([{ year: 2026, days: 4 }, { year: 2027, days: 2 }]);
  });
  it('샘플·보관 여행은 빼요', () => {
    expect(plannedDaysByYear([trip('s', '2027-01-01', '2027-01-03', { isSample: true }), trip('a', '2027-02-01', '2027-02-02', { archived: true })], NOW)).toEqual([]);
  });
  it('다녀온 날과 계획한 날을 한 줄에: 계획만 있는 해도 막대로', () => {
    const list = [trip('past', '2025-05-01', '2025-05-03'), trip('next', '2027-03-01', '2027-03-05')];
    expect(yearSeriesWithPlan(list, NOW, 2026)).toEqual([
      { year: 2025, days: 3, planned: 0 },
      { year: 2026, days: 0, planned: 0 },
      { year: 2027, days: 0, planned: 5 },
    ]);
  });
  it('아무것도 없으면 올해까지 0인 3개 해', () => {
    expect(yearSeriesWithPlan([], NOW, 2026)).toEqual([2024, 2025, 2026].map((year) => ({ year, days: 0, planned: 0 })));
  });
});

describe('barPercent', () => {
  it('0, 최소 길이, 최대', () => {
    expect(barPercent(0, 10)).toBe(0);
    expect(barPercent(1, 1000)).toBe(4);
    expect(barPercent(10, 10)).toBe(100);
    expect(barPercent(5, 10)).toBe(50);
    expect(barPercent(5, 0)).toBe(0);
  });
});

describe('sortCountries / formatYearMonth', () => {
  const make = (name: string, status: CountryInfo['status'], month: string): CountryInfo => ({ code: name, name, status, month, cities: [] });
  it('다녀온 곳 최근 순 → 계획 가까운 순', () => {
    const sorted = sortCountries([make('프랑스', 'planned', '2027-03'), make('일본', 'visited', '2026-10'), make('이탈리아', 'visited', '2026-04'), make('스페인', 'planned', '2026-12')]);
    expect(sorted.map((c) => c.name)).toEqual(['일본', '이탈리아', '스페인', '프랑스']);
  });
  it('연월 표기', () => {
    expect(formatYearMonth('2026-04')).toBe('2026년 4월');
    expect(formatYearMonth('')).toBe('');
  });
});

describe('tripYears / tripsInYear', () => {
  const list = [trip('a', '2025-03-01', '2025-03-04'), trip('b', '2026-12-30', '2027-01-02'), trip('s', '2024-05-01', '2024-05-02', { isSample: true })];
  it('통계에 들어가는 여행이 걸친 해를 최근 해부터 (샘플 제외)', () => {
    expect(tripYears(list)).toEqual([2027, 2026, 2025]);
  });
  it('해를 고르면 그 해에 걸친 여행만, null이면 전부', () => {
    expect(tripsInYear(list, 2026).map((t) => t.id)).toEqual(['b']);
    expect(tripsInYear(list, 2027).map((t) => t.id)).toEqual(['b']);
    expect(tripsInYear(list, 2025).map((t) => t.id)).toEqual(['a']);
    expect(tripsInYear(list, null)).toHaveLength(3);
  });
});
