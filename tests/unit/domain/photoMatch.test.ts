import { describe, expect, it } from 'vitest';
import {
  DEFAULT_MATCH_THRESHOLDS,
  type MatchTrip,
  instantToZonedWallClock,
  isTripDate,
  matchPhoto,
  normalizeExifDateTime,
  normalizeExifOffset,
  photoLocalMoment,
} from '@/domain/photoMatch';
import type { Place, ScheduleItem, Visit } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';

function place(id: string, name: string, lat?: number, lng?: number): Place {
  return { id, name, city: '', lat, lng, category: '기타', stayMinutes: 60, priority: 2, hoursVerified: false, note: '', source: 'manual', updatedAt: STAMP };
}
function item(id: string, placeId: string, date: string, start: string, end: string): ScheduleItem {
  return { id, placeId, date, start, end, fixed: false, travelMinutes: 0, travelSource: 'estimated', updatedAt: STAMP };
}
function visit(id: string, date: string, title: string, time?: string, placeId?: string): Visit {
  return { id, date, title, time, placeId, memo: '', updatedAt: STAMP };
}

// 교토: A·C는 14m 거리, B는 A에서 약 390m
const A = place('A', '기요미즈데라', 34.9949, 135.785);
const B = place('B', '산넨자카', 34.9959, 135.7809);
const C = place('C', '기요미즈 찻집', 34.995, 135.7851);
const NO_COORDS = place('N', '숙소');

function kyoto(overrides: Partial<MatchTrip> = {}): MatchTrip {
  return {
    startDate: '2026-11-22',
    endDate: '2026-11-25',
    timezone: 'Asia/Tokyo',
    places: [A, B],
    schedule: [item('sA', 'A', '2026-11-22', '09:30', '11:00'), item('sB', 'B', '2026-11-22', '13:30', '14:30')],
    visits: [],
    ...overrides,
  };
}

function paris(): MatchTrip {
  return { startDate: '2026-11-22', endDate: '2026-11-25', timezone: 'Europe/Paris', places: [], schedule: [], visits: [] };
}

function deepFreeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    Object.values(value).forEach(deepFreeze);
    Object.freeze(value);
  }
  return value;
}

describe('EXIF 값 다듬기', () => {
  it('DateTimeOriginal 형식을 벽시계 ISO로 바꿔요', () => {
    expect(normalizeExifDateTime('2026:11:22 09:41:05')).toBe('2026-11-22T09:41:05');
    expect(normalizeExifDateTime('2026:11:22 09:41')).toBe('2026-11-22T09:41:00');
    expect(normalizeExifDateTime('0000:00:00 00:00:00')).toBeUndefined();
    expect(normalizeExifDateTime('2027:02:29 10:00:00')).toBeUndefined();
    expect(normalizeExifDateTime('2028:02:29 10:00:00')).toBe('2028-02-29T10:00:00');
    expect(normalizeExifDateTime(undefined)).toBeUndefined();
    expect(normalizeExifDateTime(12)).toBeUndefined();
  });

  it('offset을 ±HH:MM으로 정규화하고 범위를 검사해요', () => {
    expect(normalizeExifOffset('+09:00')).toBe('+09:00');
    expect(normalizeExifOffset('-0500')).toBe('-05:00');
    expect(normalizeExifOffset('Z')).toBe('+00:00');
    expect(normalizeExifOffset('+05:45')).toBe('+05:45');
    expect(normalizeExifOffset('+15:00')).toBeUndefined();
    expect(normalizeExifOffset('nine')).toBeUndefined();
  });
});

describe('사진의 여행지 현지 날짜', () => {
  it('기기 시간대와 무관하게 순간을 여행 시간대로 옮겨요', () => {
    // 2026-11-22T22:30Z = 파리 23:30 (CET)
    expect(instantToZonedWallClock(Date.UTC(2026, 10, 22, 22, 30, 15), 'Europe/Paris')).toBe('2026-11-22T23:30:15');
  });

  it('자정 직전: 서울 시각(+09:00)으로 찍었어도 파리 날짜는 전날이에요', () => {
    const match = matchPhoto({ takenAt: '2026-11-23T07:30:00', offset: '+09:00' }, paris());
    expect(match.status).toBe('day-only');
    if (match.status !== 'day-only') return;
    expect(match.moment).toEqual({ date: '2026-11-22', time: '23:30', assumedLocal: false });
  });

  it('자정 직후: 파리 다음 날로 넘어가요', () => {
    const moment = photoLocalMoment({ takenAt: '2026-11-23T08:30:00', offset: '+09:00' }, 'Europe/Paris');
    expect(moment).toEqual({ date: '2026-11-23', time: '00:30', assumedLocal: false });
  });

  it('23:59:59와 00:00:00의 경계', () => {
    expect(photoLocalMoment({ takenAt: '2026-11-22T23:59:59', offset: '+01:00' }, 'Europe/Paris')?.date).toBe('2026-11-22');
    expect(photoLocalMoment({ takenAt: '2026-11-23T00:00:00', offset: '+01:00' }, 'Europe/Paris')?.date).toBe('2026-11-23');
  });

  it('DST 시작일(뉴욕 2026-03-08): EST offset 사진이 EDT 현지 시각으로 바뀌어요', () => {
    const tz = 'America/New_York';
    // 03:30 EST = 08:30Z = 04:30 EDT (02:00→03:00 건너뜀)
    expect(photoLocalMoment({ takenAt: '2026-03-08T03:30:00', offset: '-05:00' }, tz)).toEqual({ date: '2026-03-08', time: '04:30', assumedLocal: false });
    // 06:59Z = 01:59 EST (전환 직전)
    expect(photoLocalMoment({ takenAt: '2026-03-08T06:59:00', offset: '+00:00' }, tz)?.time).toBe('01:59');
    // 07:00Z = 03:00 EDT (전환 직후)
    expect(photoLocalMoment({ takenAt: '2026-03-08T07:00:00', offset: '+00:00' }, tz)?.time).toBe('03:00');
  });

  it('DST 종료일(뉴욕 2026-11-01): 같은 01:30이 두 번 나와도 날짜는 같아요', () => {
    const tz = 'America/New_York';
    expect(photoLocalMoment({ takenAt: '2026-11-01T05:30:00', offset: '+00:00' }, tz)).toEqual({ date: '2026-11-01', time: '01:30', assumedLocal: false });
    expect(photoLocalMoment({ takenAt: '2026-11-01T06:30:00', offset: '+00:00' }, tz)).toEqual({ date: '2026-11-01', time: '01:30', assumedLocal: false });
    // 하루 전 저녁 offset -04:00 → 그대로
    expect(photoLocalMoment({ takenAt: '2026-10-31T23:10:00', offset: '-04:00' }, tz)?.date).toBe('2026-10-31');
  });

  it('월말: UTC 1월 31일 16시는 서울 2월 1일 새벽이에요', () => {
    const trip: MatchTrip = { startDate: '2026-01-30', endDate: '2026-02-02', timezone: 'Asia/Seoul', places: [], schedule: [], visits: [] };
    const match = matchPhoto({ takenAt: '2026-01-31T16:00:00', offset: '+00:00' }, trip);
    expect(match.status).toBe('day-only');
    if (match.status === 'day-only') expect(match.moment.date).toBe('2026-02-01');
  });

  it('윤년 2월 29일과 날짜 넘김', () => {
    expect(photoLocalMoment({ takenAt: '2028-02-29T12:00:00', offset: '+09:00' }, 'Asia/Tokyo')?.date).toBe('2028-02-29');
    expect(photoLocalMoment({ takenAt: '2028-02-29T20:00:00', offset: '-05:00' }, 'Asia/Tokyo')).toEqual({ date: '2028-03-01', time: '10:00', assumedLocal: false });
    expect(photoLocalMoment({ takenAt: '2028-02-28T20:00:00', offset: '-05:00' }, 'Asia/Tokyo')?.date).toBe('2028-02-29');
    // 평년의 2월 29일은 잘못된 값
    expect(photoLocalMoment({ takenAt: '2027-02-29T12:00:00', offset: '+09:00' }, 'Asia/Tokyo')).toBeNull();
  });

  it('offset이 없으면 벽시계를 여행지 현지 시각으로 보고 그렇다고 알려요', () => {
    const match = matchPhoto({ takenAt: '2026-11-22T13:40:00' }, paris());
    expect(match.status).toBe('day-only');
    if (match.status === 'day-only') expect(match.moment).toEqual({ date: '2026-11-22', time: '13:40', assumedLocal: true });
  });

  it('잘못된 offset도 추측하지 않고 현지 시각으로 봐요', () => {
    expect(photoLocalMoment({ takenAt: '2026-11-22T13:40:00', offset: '+99:00' }, 'Europe/Paris')?.assumedLocal).toBe(true);
  });

  it('촬영 시각이 없으면 no-time', () => {
    expect(matchPhoto({}, kyoto()).status).toBe('no-time');
    expect(matchPhoto({ takenAt: 'garbage' }, kyoto()).status).toBe('no-time');
  });
});

describe('여행 기간', () => {
  it('기간 밖이면 outside-trip (현지 날짜 기준)', () => {
    const before = matchPhoto({ takenAt: '2026-11-21T23:59:00', offset: '+09:00', lat: A.lat, lng: A.lng }, kyoto());
    expect(before.status).toBe('outside-trip');
    const after = matchPhoto({ takenAt: '2026-11-26T00:00:00', offset: '+09:00' }, kyoto());
    expect(after.status).toBe('outside-trip');
    // UTC로는 21일이지만 도쿄로는 22일 → 기간 안
    const inside = matchPhoto({ takenAt: '2026-11-21T15:30:00', offset: '+00:00' }, kyoto());
    expect(inside.status).not.toBe('outside-trip');
  });

  it('isTripDate', () => {
    expect(isTripDate(kyoto(), '2026-11-22')).toBe(true);
    expect(isTripDate(kyoto(), '2026-11-26')).toBe(false);
    expect(isTripDate(kyoto(), '2026-13-01')).toBe(false);
  });
});

describe('장소 연결', () => {
  it('GPS가 한 곳에만 가까우면 gps로 연결하고 그날 일정 id를 붙여요', () => {
    const match = matchPhoto({ takenAt: '2026-11-22T16:00:00', offset: '+09:00', lat: 34.99495, lng: 135.78505 }, kyoto());
    expect(match.status).toBe('matched');
    if (match.status !== 'matched') return;
    expect(match.by).toBe('gps');
    expect(match.target.placeId).toBe('A');
    expect(match.target.scheduleItemId).toBe('sA');
  });

  it('GPS 후보가 여럿이면 시간까지 맞는 곳이 하나일 때만 연결해요', () => {
    const trip = kyoto({ places: [A, B, C] });
    const timed = matchPhoto({ takenAt: '2026-11-22T10:00:00', offset: '+09:00', lat: A.lat, lng: A.lng }, trip);
    expect(timed.status).toBe('matched');
    if (timed.status === 'matched') expect(timed.target.placeId).toBe('A');

    const untimed = matchPhoto({ takenAt: '2026-11-22T18:30:00', offset: '+09:00', lat: A.lat, lng: A.lng }, trip);
    expect(untimed.status).toBe('ambiguous');
    if (untimed.status !== 'ambiguous') return;
    expect(untimed.by).toBe('gps');
    expect(untimed.candidates.map((c) => c.placeId)).toEqual(['A', 'C']);
  });

  it('GPS가 없으면 시각으로 하나만 맞아도 자동 연결하지 않고 그곳을 제안해요 (suggested, AC-ID3-5)', () => {
    const match = matchPhoto({ takenAt: '2026-11-22T13:40:00', offset: '+09:00' }, kyoto());
    expect(match.status).toBe('suggested');
    if (match.status !== 'suggested') return;
    expect(match.by).toBe('time');
    expect(match.target.placeId).toBe('B');
    expect(match.target.minutesApart).toBe(0);
  });

  it('시각 후보가 여럿이면 ambiguous (자동으로 고르지 않아요)', () => {
    // A 끝 11:00(80분 전), B 시작 13:30(70분 뒤) 둘 다 90분 안
    const match = matchPhoto({ takenAt: '2026-11-22T12:20:00', offset: '+09:00' }, kyoto());
    expect(match.status).toBe('ambiguous');
    if (match.status !== 'ambiguous') return;
    expect(match.candidates.map((c) => c.placeId)).toEqual(['B', 'A']);
  });

  it('같은 장소의 일정과 방문 기록은 후보 하나로 묶여요', () => {
    const trip = kyoto({ visits: [visit('v1', '2026-11-22', '기요미즈데라 방문', '09:45', 'A')] });
    const match = matchPhoto({ takenAt: '2026-11-22T08:30:00', offset: '+09:00' }, trip);
    expect(match.status).toBe('suggested');
    if (match.status !== 'suggested') return;
    expect(match.target).toMatchObject({ placeId: 'A', visitId: 'v1', scheduleItemId: 'sA' });
  });

  it('장소 없는 방문 기록도 시각으로 제안돼요', () => {
    const trip = kyoto({ schedule: [], visits: [visit('v2', '2026-11-23', '골목 카페', '15:00')] });
    const match = matchPhoto({ takenAt: '2026-11-23T15:20:00' }, trip);
    expect(match.status).toBe('suggested');
    if (match.status !== 'suggested') return;
    expect(match.target).toMatchObject({ visitId: 'v2', label: '골목 카페' });
    expect(match.moment.assumedLocal).toBe(true);
  });

  it('GPS가 모든 장소에서 멀면 그 장소들의 일정으로 시각 연결하지 않아요', () => {
    const match = matchPhoto({ takenAt: '2026-11-22T10:00:00', offset: '+09:00', lat: 35.1, lng: 135.9 }, kyoto());
    expect(match.status).toBe('day-only');
  });

  it('좌표 없는 장소의 일정은 GPS가 있어도 시각 후보가 돼요 (위치로 확인되지 않아 제안만)', () => {
    const trip = kyoto({ places: [A, NO_COORDS], schedule: [item('sN', 'N', '2026-11-22', '20:00', '21:00')] });
    const match = matchPhoto({ takenAt: '2026-11-22T20:30:00', offset: '+09:00', lat: 35.1, lng: 135.9 }, trip);
    expect(match.status).toBe('suggested');
    if (match.status === 'suggested') expect(match.target.placeId).toBe('N');
  });

  it('offset이 없으면 GPS가 한 곳에만 맞아도 자동 연결하지 않고 제안해요 (UTC 미확정)', () => {
    const match = matchPhoto({ takenAt: '2026-11-22T10:00:00', lat: 34.99495, lng: 135.78505 }, kyoto());
    expect(match.status).toBe('suggested');
    if (match.status !== 'suggested') return;
    expect(match.by).toBe('gps');
    expect(match.target.placeId).toBe('A');
    expect(match.moment.assumedLocal).toBe(true);
    expect(match.reason).toContain('시간대 정보가 없어');
  });

  it('자동 연결 상태 표: UTC 확정 + GPS + 단일 후보만 matched', () => {
    const gps = { lat: 34.99495, lng: 135.78505 };
    const table = [
      { facts: { takenAt: '2026-11-22T10:00:00', offset: '+09:00', ...gps }, status: 'matched' },
      { facts: { takenAt: '2026-11-22T10:00:00', ...gps }, status: 'suggested' },
      { facts: { takenAt: '2026-11-22T10:00:00', offset: '+09:00' }, status: 'suggested' },
      { facts: { takenAt: '2026-11-22T10:00:00' }, status: 'suggested' },
      { facts: { takenAt: '2026-11-22T12:20:00', offset: '+09:00' }, status: 'ambiguous' },
      { facts: { takenAt: '2026-11-24T19:00:00', offset: '+09:00' }, status: 'day-only' },
      { facts: { ...gps }, status: 'no-time' },
    ] as const;
    expect(table.map((row) => matchPhoto(row.facts, kyoto()).status)).toEqual(table.map((row) => row.status));
  });

  it('맞는 게 없으면 날짜에만 담아요', () => {
    const match = matchPhoto({ takenAt: '2026-11-24T19:00:00', offset: '+09:00' }, kyoto());
    expect(match.status).toBe('day-only');
  });

  it('기준값을 바꿀 수 있어요', () => {
    const wide = matchPhoto({ takenAt: '2026-11-22T18:30:00', offset: '+09:00', lat: A.lat, lng: A.lng }, kyoto(), { distanceMeters: 500, minutes: 30 });
    expect(wide.status).toBe('ambiguous');
    expect(DEFAULT_MATCH_THRESHOLDS).toEqual({ distanceMeters: 150, minutes: 90 });
  });

  it('여행 데이터를 고치지 않아요 (예정 시간 그대로)', () => {
    const trip = deepFreeze(kyoto({ visits: [visit('v1', '2026-11-22', '방문', '09:45', 'A')] }));
    expect(() => matchPhoto({ takenAt: '2026-11-22T10:00:00', offset: '+09:00', lat: A.lat, lng: A.lng }, trip)).not.toThrow();
    expect(trip.schedule[0]?.start).toBe('09:30');
  });
});
