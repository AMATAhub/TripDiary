import { describe, expect, it } from 'vitest';
import { diffDays } from '@/domain/date';
import {
  EMPTY_FILTER,
  filterShared,
  groupByDay,
  isBlocked,
  newShareToken,
  parseShareToken,
  parseShared,
  safeHttpUrl,
  sharedStyles,
  sharedToTrip,
  sortShared,
  tripToShared,
} from '@/domain/share';
import { SAMPLE_SHARED } from '@/features/shared/sampleShared';
import { type SharedItinerary, type Trip, sharedItinerarySchema, tripSchema } from '@/domain/types';

const NOW = new Date('2026-11-14T03:00:00.000Z');
const STAMP = '2026-01-01T00:00:00.000Z';
const AUTHOR = { id: 'local', name: '여행자' };
const OPTIONS = { token: 'tok12345', visibility: 'link' as const, includeNotes: false, now: NOW };

function makeTrip(overrides: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id: 'trip_1',
    name: '가을 교토',
    destinations: [{ city: '교토', country: '일본', countryCode: '392', lat: 35.01, lng: 135.77 }],
    startDate: '2025-11-10',
    endDate: '2025-11-12',
    timezone: 'Asia/Tokyo',
    cover: 'photo:abc',
    companionStyle: '커플',
    themes: ['산책', '문화'],
    companions: [{ name: '민지' }],
    budget: 1_200_000,
    lodging: { name: '비밀 호텔' },
    places: [
      { id: 'p1', name: '기요미즈데라', category: '문화', stayMinutes: 90, lat: 34.99, lng: 135.78, note: '아침 일찍', updatedAt: STAMP },
      { id: 'p2', name: '니시키 시장', category: '맛집', stayMinutes: 60, lat: 35.005, lng: 135.764, note: '', updatedAt: STAMP },
      { id: 'p3', name: '비밀 호텔', category: '숙소', stayMinutes: 30, lat: 35.0, lng: 135.76, note: '문 앞 비밀번호 1234', updatedAt: STAMP },
    ],
    schedule: [
      { id: 's2', placeId: 'p2', date: '2025-11-10', start: '13:00', end: '14:00', updatedAt: STAMP },
      { id: 's1', placeId: 'p1', date: '2025-11-10', start: '09:30', end: '11:00', updatedAt: STAMP },
      { id: 's3', placeId: 'p3', date: '2025-11-10', start: '20:00', end: '20:30', updatedAt: STAMP },
      { id: 's4', placeId: 'p2', date: '2025-11-12', start: '10:00', end: '11:00', updatedAt: STAMP },
    ],
    visits: [{ id: 'v1', date: '2025-11-10', title: '비밀 방문', memo: '개인 기록', updatedAt: STAMP }],
    notes: [{ date: '2025-11-10', text: '개인 감상', updatedAt: STAMP }],
    createdAt: STAMP,
    updatedAt: STAMP,
    ...overrides,
  });
}

function shared(overrides: Partial<SharedItinerary> = {}): SharedItinerary {
  return sharedItinerarySchema.parse({
    token: 'tok12345',
    title: '교토 사흘',
    author: { id: 'a1', name: '작성자' },
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    timezone: 'Asia/Tokyo',
    month: '2025-11',
    days: 3,
    themes: ['산책'],
    items: [
      { day: 1, start: '09:00', name: '후시미 이나리', category: '문화', stayMinutes: 90, lat: 34.967, lng: 135.773, note: '' },
      { day: 1, name: '니시키 시장', category: '맛집', stayMinutes: 60, lat: 35.005, lng: 135.764, note: '점심' },
      { day: 3, start: '10:00', name: '아라시야마', category: '자연', stayMinutes: 120, lat: 35.017, lng: 135.672, note: '' },
    ],
    createdAt: '2026-01-01T00:00:00.000Z',
    ...overrides,
  });
}

describe('tripToShared', () => {
  it('개인 정보를 걸러 내요', () => {
    const result = tripToShared(makeTrip(), AUTHOR, OPTIONS);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    const json = JSON.stringify(result.shared);
    expect(json).not.toContain('photo:');
    expect(json).not.toContain('민지');
    expect(json).not.toContain('1200000');
    expect(json).not.toContain('비밀');
    expect(json).not.toContain('개인');
    expect(json).not.toContain('아침 일찍');
    expect(result.shared.cover).toBeUndefined();
    expect(sharedItinerarySchema.safeParse(result.shared).success).toBe(true);
  });

  it('일정을 날짜 대신 몇째 날로 바꾸고 숙소는 뺀다', () => {
    const result = tripToShared(makeTrip(), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('실패');
    expect(result.shared.items.map((item) => [item.day, item.name])).toEqual([
      [1, '기요미즈데라'],
      [1, '니시키 시장'],
      [3, '니시키 시장'],
    ]);
    expect(result.shared.month).toBe('2025-11');
    expect(result.shared.days).toBe(3);
  });

  it('메모는 옵션을 켰을 때만 넣어요', () => {
    const result = tripToShared(makeTrip(), AUTHOR, { ...OPTIONS, includeNotes: true });
    if (!result.ok) throw new Error('실패');
    expect(result.shared.items[0]?.note).toBe('아침 일찍');
  });

  it('공유본에서 다시 공유하면 출처를 이어 가요', () => {
    const origin = { token: 'orig1234', title: '원본', author: '원작자' };
    const result = tripToShared(makeTrip({ origin }), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('실패');
    expect(result.shared.origin).toEqual(origin);
  });

  it('asset·art 커버는 남겨요', () => {
    const result = tripToShared(makeTrip({ cover: 'asset:/img/kyoto-a.webp' }), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('실패');
    expect(result.shared.cover).toBe('asset:/img/kyoto-a.webp');
  });

  it('샘플 여행과 일정 없는 여행은 공유할 수 없어요', () => {
    expect(tripToShared(makeTrip({ isSample: true }), AUTHOR, OPTIONS)).toEqual({ ok: false, reason: 'sample' });
    expect(tripToShared(makeTrip({ schedule: [] }), AUTHOR, OPTIONS)).toEqual({ ok: false, reason: 'empty' });
  });
});

describe('sharedToTrip', () => {
  it('새 id로 여행을 만들고 출처를 남겨요', () => {
    const source = shared();
    const trip = sharedToTrip(source, '2026-12-20', NOW);
    expect(tripSchema.safeParse(trip).success).toBe(true);
    expect(trip.id).not.toBe(source.token);
    expect(trip.startDate).toBe('2026-12-20');
    expect(trip.endDate).toBe('2026-12-22');
    expect(trip.origin).toEqual({ token: 'tok12345', title: '교토 사흘', author: '작성자' });
    expect(trip.places.every((place) => place.source === 'shared' && !place.hoursVerified)).toBe(true);
    expect(trip.schedule.every((item) => !item.fixed)).toBe(true);
    expect(trip.companions).toEqual([]);
    expect(trip.isSample).toBe(false);
  });

  it('하루 활동 시간을 일정의 가장 이른 시작과 가장 늦은 끝까지 넓혀요 (30분 단위)', () => {
    const early = shared({
      items: [
        { day: 1, start: '08:30', name: '왕궁', category: '문화', stayMinutes: 90, note: '' },
        { day: 1, start: '20:15', name: '야시장', category: '맛집', stayMinutes: 100, note: '' },
      ],
    });
    const trip = sharedToTrip(early, '2026-12-20', NOW);
    expect(trip.dayStart).toBe('08:30');
    expect(trip.dayEnd).toBe('22:00');
    const first = trip.schedule[0]!;
    expect(first.start >= trip.dayStart).toBe(true);
  });

  it('09:00–21:00 안에 들어오는 일정이면 기본 시간을 그대로 둬요', () => {
    const trip = sharedToTrip(shared(), '2026-12-20', NOW);
    expect(trip.dayStart).toBe('09:00');
    expect(trip.dayEnd).toBe('21:00');
  });

  it('밤늦게 끝나는 일정도 하루 끝은 23:59를 넘지 않아요', () => {
    const late = shared({ items: [{ day: 1, start: '23:00', name: '야경', category: '자연', stayMinutes: 120, note: '' }] });
    const trip = sharedToTrip(late, '2026-12-20', NOW);
    expect(trip.dayEnd).toBe('23:59');
    expect(trip.dayStart).toBe('09:00');
  });

  it('두 번 복사하면 id가 서로 달라요', () => {
    const a = sharedToTrip(shared(), '2026-12-20', NOW);
    const b = sharedToTrip(shared(), '2026-12-20', NOW);
    expect(a.id).not.toBe(b.id);
    expect(a.places[0]?.id).not.toBe(b.places[0]?.id);
  });

  it('시작 시각이 없는 항목은 앞 일정 뒤에 이어 놓아요', () => {
    const trip = sharedToTrip(shared(), '2026-12-20', NOW);
    const day1 = trip.schedule.filter((item) => item.date === '2026-12-20');
    expect(day1).toHaveLength(2);
    expect(day1[0]?.start).toBe('09:00');
    expect(day1[0]?.end).toBe('10:30');
    expect(day1[1]!.start > day1[0]!.end).toBe(true);
    expect(day1[1]?.travelMinutes).toBeGreaterThan(0);
  });

  it('달 말 시작일에서도 날짜가 이어져요', () => {
    const trip = sharedToTrip(shared(), '2026-01-30', NOW);
    expect(trip.schedule.map((item) => item.date)).toEqual(['2026-01-30', '2026-01-30', '2026-02-01']);
    expect(trip.endDate).toBe('2026-02-01');
  });

  it('윤년 2월을 건너가요', () => {
    const trip = sharedToTrip(shared(), '2028-02-28', NOW);
    expect(trip.schedule.map((item) => item.date)).toEqual(['2028-02-28', '2028-02-28', '2028-03-01']);
    expect(diffDays(trip.startDate, trip.endDate)).toBe(2);
    const plain = sharedToTrip(shared(), '2027-02-28', NOW);
    expect(plain.endDate).toBe('2027-03-02');
  });

  it('잘못된 시작일은 거부해요', () => {
    expect(() => sharedToTrip(shared(), '2026-02-30', NOW)).toThrow();
  });

  it('같은 장소는 하나로 합쳐요', () => {
    const trip = sharedToTrip(
      shared({
        items: [
          { day: 1, start: '09:00', name: '같은 곳', category: '문화', stayMinutes: 60, lat: 35, lng: 135, note: '' },
          { day: 2, start: '09:00', name: '같은 곳', category: '문화', stayMinutes: 60, lat: 35, lng: 135, note: '' },
        ],
      }),
      '2026-12-20',
      NOW,
    );
    expect(trip.places).toHaveLength(1);
    expect(trip.schedule).toHaveLength(2);
  });

  it('공유한 여행을 그대로 복사하는 왕복이 유효해요', () => {
    const result = tripToShared(makeTrip(), AUTHOR, OPTIONS);
    if (!result.ok) throw new Error('실패');
    const copy = sharedToTrip(result.shared, '2027-03-01', NOW);
    expect(copy.schedule).toHaveLength(3);
    expect(copy.endDate).toBe('2027-03-03');
  });
});

describe('목록 도우미', () => {
  const list = [
    shared({ token: 'aaaa1', title: '교토 사흘', month: '2025-11', days: 3, themes: ['산책'], copies: 5, createdAt: '2026-03-01T00:00:00.000Z' }),
    shared({
      token: 'bbbb2',
      title: '파리 엿새',
      destinations: [{ city: '파리', country: '프랑스', countryCode: '250' }],
      month: '2025-06',
      days: 6,
      themes: ['문화', '미식'],
      copies: 40,
      createdAt: '2026-02-01T00:00:00.000Z',
    }),
    shared({ token: 'cccc3', title: '방콕 이레', destinations: [{ city: '방콕', country: '태국', countryCode: '764' }], month: '2025-12', days: 7, themes: ['미식'], copies: 12, createdAt: '2026-04-01T00:00:00.000Z' }),
  ];

  it('월·스타일·일수·검색으로 거르고', () => {
    expect(filterShared(list, { ...EMPTY_FILTER, month: 6 }).map((s) => s.token)).toEqual(['bbbb2']);
    expect(filterShared(list, { ...EMPTY_FILTER, style: '미식' }).map((s) => s.token)).toEqual(['bbbb2', 'cccc3']);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'short' }).map((s) => s.token)).toEqual(['aaaa1']);
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'medium' }).map((s) => s.token)).toEqual(['bbbb2', 'cccc3']); // 1주 = 4–7일
    expect(filterShared(list, { ...EMPTY_FILTER, days: 'long' }).map((s) => s.token)).toEqual([]); // 2주 이상 = 8일~
    expect(filterShared(list, { ...EMPTY_FILTER, query: ' 프랑스 ' }).map((s) => s.token)).toEqual(['bbbb2']);
    expect(filterShared(list, { ...EMPTY_FILTER, query: 'ZZZ' })).toEqual([]);
  });

  it('짧은 일정순은 일수 오름차순이고 같으면 최신순이에요', () => {
    expect(sortShared(list, 'short').map((s) => s.token)).toEqual(['aaaa1', 'bbbb2', 'cccc3']);
  });

  it('최신순·복사 많은 순으로 정렬해요', () => {
    expect(sortShared(list, 'recent').map((s) => s.token)).toEqual(['cccc3', 'aaaa1', 'bbbb2']);
    expect(sortShared(list, 'copies').map((s) => s.token)).toEqual(['bbbb2', 'cccc3', 'aaaa1']);
  });

  it('스타일 목록과 차단 판정', () => {
    expect(sharedStyles(list)).toEqual(['문화', '미식', '산책']);
    expect(isBlocked(list[0]!, [{ id: 'a1' }])).toBe(true);
    expect(isBlocked(list[0]!, [{ id: 'zz' }])).toBe(false);
  });

  it('일수대로 묶고 빈 날도 보여 줘요', () => {
    const groups = groupByDay(shared());
    expect(groups.map((group) => group.items.length)).toEqual([2, 0, 1]);
  });
});

describe('토큰과 주소 검증', () => {
  it('토큰 모양을 확인해요', () => {
    expect(parseShareToken('abc12345')).toEqual({ kind: 'token', token: 'abc12345' });
    expect(parseShareToken('preview:trip_abc')).toEqual({ kind: 'preview', tripId: 'trip_abc' });
    expect(parseShareToken('<script>')).toBeNull();
    expect(parseShareToken('ab')).toBeNull();
    expect(parseShareToken(undefined)).toBeNull();
    expect(parseShareToken('preview:')).toBeNull();
  });

  it('새 토큰은 서로 달라요', () => {
    const a = newShareToken();
    expect(a).toMatch(/^[a-z0-9]{12}$/);
    expect(newShareToken()).not.toBe(a);
  });

  it('http·https 주소만 통과해요', () => {
    expect(safeHttpUrl('https://example.com/a')).toBe('https://example.com/a');
    expect(safeHttpUrl('http://example.com')).toBe('http://example.com/');
    expect(safeHttpUrl('javascript:alert(1)')).toBeNull();
    expect(safeHttpUrl('data:text/html,hi')).toBeNull();
    expect(safeHttpUrl('not a url')).toBeNull();
  });

  it('잘못된 공유본은 거부해요', () => {
    expect(parseShared({ token: 'x' })).toBeNull();
    expect(parseShared(shared())).not.toBeNull();
  });
});

describe('샘플 공유 일정', () => {
  it('모두 검증을 통과하고 복사하면 올바른 여행이 돼요', () => {
    expect(SAMPLE_SHARED.length).toBeGreaterThanOrEqual(6);
    expect(new Set(SAMPLE_SHARED.map((sample) => sample.token)).size).toBe(SAMPLE_SHARED.length);
    for (const sample of SAMPLE_SHARED) {
      expect(sample.isSample).toBe(true);
      expect(sample.items.every((item) => item.lat !== undefined && item.lng !== undefined)).toBe(true);
      expect(tripSchema.safeParse(sharedToTrip(sample, '2026-12-20', NOW)).success).toBe(true);
    }
  });
});
