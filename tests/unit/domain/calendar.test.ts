import { describe, expect, it } from 'vitest';
import { buildDateIndex, entryFor, monthWeeks, tripsInRange, weekLayout } from '@/domain/calendar';
import { type Trip, tripSchema } from '@/domain/types';

function trip(id: string, startDate: string, endDate: string, extra: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id,
    name: id,
    destinations: [{ city: '도쿄', country: '일본', countryCode: '392' }],
    startDate,
    endDate,
    timezone: 'Asia/Tokyo',
    createdAt: '2026-01-01T00:00:00.000Z',
    updatedAt: '2026-01-01T00:00:00.000Z',
    ...extra,
  });
}

describe('monthWeeks', () => {
  it('2026년 11월: 일요일 시작, 말일 포함, 앞뒤 달 칸은 inMonth=false', () => {
    const weeks = monthWeeks(2026, 11);
    expect(weeks).toHaveLength(5);
    expect(weeks[0]?.[0]).toEqual({ date: '2026-11-01', inMonth: true, weekday: 0 });
    expect(weeks[4]?.[6]).toEqual({ date: '2026-12-05', inMonth: false, weekday: 6 });
    expect(weeks.every((week) => week.length === 7)).toBe(true);
  });
  it('1일이 토요일이면 첫 주 앞쪽이 이전 달 (2026년 8월 → 6주)', () => {
    const weeks = monthWeeks(2026, 8);
    expect(weeks[0]?.[0]?.date).toBe('2026-07-26');
    expect(weeks[0]?.[0]?.inMonth).toBe(false);
    expect(weeks[0]?.[6]?.date).toBe('2026-08-01');
    expect(weeks).toHaveLength(6);
    expect(weeks[5]?.[1]?.date).toBe('2026-08-31');
  });
  it('2월이 일요일에 시작해 28일이면 4주 (2026년 2월)', () => {
    const weeks = monthWeeks(2026, 2);
    expect(weeks).toHaveLength(4);
    expect(weeks[3]?.[6]?.date).toBe('2026-02-28');
    expect(weeks.flat().every((cell) => cell.inMonth)).toBe(true);
  });
  it('윤년 2월은 29일까지 (2028년)', () => {
    const cells = monthWeeks(2028, 2).flat().filter((cell) => cell.inMonth);
    expect(cells).toHaveLength(29);
    expect(cells[28]?.date).toBe('2028-02-29');
    expect(monthWeeks(2027, 2).flat().filter((cell) => cell.inMonth)).toHaveLength(28);
  });
  it('연말·연초를 넘는 격자 (2026년 12월 → 2027-01)', () => {
    const weeks = monthWeeks(2026, 12);
    expect(weeks[weeks.length - 1]?.[6]?.date).toBe('2027-01-02');
    const jan = monthWeeks(2027, 1);
    expect(jan[0]?.[0]?.date).toBe('2026-12-27');
  });
  it('요일이 칸 위치와 같아요', () => {
    for (const week of monthWeeks(2026, 11)) week.forEach((cell, col) => expect(cell.weekday).toBe(col));
  });
});

describe('buildDateIndex', () => {
  const a = trip('a', '2026-11-29', '2026-12-02', {
    places: [{ id: 'p1', name: '카페', category: '카페', updatedAt: '2026-01-01T00:00:00.000Z' }] as never,
    schedule: [
      { id: 's2', placeId: 'p1', date: '2026-11-30', start: '14:00', end: '15:00', updatedAt: '2026-01-01T00:00:00.000Z' },
      { id: 's1', placeId: 'p1', date: '2026-11-30', start: '09:00', end: '10:00', updatedAt: '2026-01-01T00:00:00.000Z' },
    ] as never,
    visits: [{ id: 'v1', date: '2026-12-01', title: '시장', updatedAt: '2026-01-01T00:00:00.000Z' }] as never,
  });
  const b = trip('b', '2026-12-02', '2026-12-02');
  const index = buildDateIndex([a, b]);

  it('여러 달에 걸친 여행이 날짜마다 들어가요', () => {
    expect(entryFor(index, '2026-11-29').tripIds).toEqual(['a']);
    expect(entryFor(index, '2026-12-02').tripIds).toEqual(['a', 'b']);
    expect(entryFor(index, '2026-12-03').tripIds).toEqual([]);
  });
  it('일정은 시작 시각 순, 장소 이름을 붙여요', () => {
    expect(entryFor(index, '2026-11-30').items.map((item) => [item.id, item.placeName])).toEqual([['s1', '카페'], ['s2', '카페']]);
  });
  it('방문 기록은 그 날짜에만', () => {
    expect(entryFor(index, '2026-12-01').visits).toHaveLength(1);
    expect(entryFor(index, '2026-11-30').visits).toHaveLength(0);
  });
  it('해를 넘기는 여행', () => {
    const idx = buildDateIndex([trip('y', '2026-12-30', '2027-01-02')]);
    expect(entryFor(idx, '2027-01-01').tripIds).toEqual(['y']);
    expect(entryFor(idx, '2027-01-03').tripIds).toEqual([]);
  });
  it('윤년 2월 29일', () => {
    const idx = buildDateIndex([trip('l', '2028-02-28', '2028-03-01')]);
    expect(entryFor(idx, '2028-02-29').tripIds).toEqual(['l']);
  });
});

describe('weekLayout', () => {
  const week = monthWeeks(2026, 11)[4]!; // 11/29 ~ 12/05
  it('주를 넘어 이어지는 여행은 continues 표시', () => {
    const { segments } = weekLayout(week, [trip('a', '2026-11-25', '2026-12-01')]);
    expect(segments).toEqual([{ tripId: 'a', startCol: 0, endCol: 2, lane: 0, continuesBefore: true, continuesAfter: false }]);
    const next = weekLayout(monthWeeks(2026, 12)[1]!, [trip('a', '2026-11-25', '2026-12-01')]);
    expect(next.segments).toEqual([]);
  });
  it('겹치는 여행은 다른 줄, 안 겹치면 같은 줄을 써요', () => {
    const { segments } = weekLayout(week, [trip('a', '2026-11-29', '2026-11-30'), trip('b', '2026-11-29', '2026-12-03'), trip('c', '2026-12-02', '2026-12-04')]);
    const lane = (id: string) => segments.find((segment) => segment.tripId === id)?.lane;
    expect(lane('b')).toBe(0);
    expect(lane('a')).toBe(1);
    expect(lane('c')).toBe(1);
  });
  it('줄이 모자라면 overflow로 세요', () => {
    const many = [1, 2, 3, 4].map((n) => trip(`t${n}`, '2026-11-29', '2026-11-30'));
    const { segments, overflow } = weekLayout(week, many, 3);
    expect(segments).toHaveLength(3);
    expect(overflow.slice(0, 3)).toEqual([1, 1, 0]);
  });
  it('겹치지 않는 여행은 걸러요', () => {
    expect(weekLayout(week, [trip('x', '2026-01-01', '2026-01-03')]).segments).toEqual([]);
    expect(tripsInRange([trip('x', '2026-01-01', '2026-01-03'), trip('y', '2026-11-30', '2026-11-30')], '2026-11-29', '2026-12-05').map((t) => t.id)).toEqual(['y']);
  });
});

describe('성능', () => {
  it('여행 50개 × 일정 100개 색인', () => {
    const trips = Array.from({ length: 50 }, (_, i) =>
      trip(`t${i}`, '2026-11-01', '2026-11-14', {
        places: [{ id: 'p', name: '장소', category: '기타', updatedAt: '2026-01-01T00:00:00.000Z' }] as never,
        schedule: Array.from({ length: 100 }, (_, n) => ({ id: `s${i}-${n}`, placeId: 'p', date: `2026-11-${String((n % 14) + 1).padStart(2, '0')}`, start: '09:00', end: '10:00', updatedAt: '2026-01-01T00:00:00.000Z' })) as never,
      }),
    );
    const started = performance.now();
    const index = buildDateIndex(trips);
    expect(entryFor(index, '2026-11-01').items.length).toBe(50 * 8);
    expect(performance.now() - started).toBeLessThan(500);
  });
});
