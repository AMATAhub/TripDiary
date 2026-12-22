import { describe, expect, it } from 'vitest';
import {
  DAILY_CAP,
  GRID_MINUTES,
  LAST_MINUTE,
  addPlaceToSchedule,
  autoSchedule,
  conflictsByItem,
  dayWindow,
  detectConflicts,
  displayTravel,
  findSlot,
  hoursUnconfirmed,
  insertPlaceAt,
  josa,
  moveItem,
  moveItemToDate,
  previewPlaceAt,
  pushSummary,
  recommendationReport,
  removeItem,
  reorderDay,
  setItemFixed,
  setItemTime,
  setItemTravel,
} from '@/domain/schedule';
import { timeToMinutes } from '@/domain/date';
import { type Place, type ScheduleItem, type Trip, tripSchema } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';

function place(id: string, extra: Partial<Place> = {}): Place {
  return {
    id,
    name: extra.name ?? id,
    city: '교토',
    lat: 35.0,
    lng: 135.77,
    category: '문화',
    stayMinutes: 60,
    priority: 2,
    hoursVerified: false,
    note: '',
    source: 'manual',
    updatedAt: STAMP,
    ...extra,
  };
}

function item(id: string, placeId: string, date: string, start: string, end: string, extra: Partial<ScheduleItem> = {}): ScheduleItem {
  return { id, placeId, date, start, end, fixed: false, travelMinutes: 0, travelSource: 'estimated', updatedAt: STAMP, ...extra };
}

function trip(extra: Partial<Trip> = {}): Trip {
  return tripSchema.parse({
    id: 't1',
    name: '교토',
    destinations: [{ city: '교토', country: '일본', countryCode: '392' }],
    startDate: '2026-11-22',
    endDate: '2026-11-24',
    timezone: 'Asia/Tokyo',
    dayStart: '09:00',
    dayEnd: '21:00',
    createdAt: STAMP,
    updatedAt: STAMP,
    ...extra,
  });
}

let counter = 0;
const makeId = () => `new-${++counter}`;

const minutes = (time: string) => timeToMinutes(time);
const onGrid = (time: string) => minutes(time) % GRID_MINUTES === 0;

/** 교토 동쪽(기요미즈 근처) 셋, 서쪽(아라시야마) 둘 */
const EAST = [
  place('kiyomizu', { name: '기요미즈데라', lat: 34.9949, lng: 135.785, stayMinutes: 90, priority: 1 }),
  place('sannen', { name: '산넨자카', lat: 34.9959, lng: 135.7809 }),
  place('gion', { name: '기온 거리', lat: 35.003, lng: 135.778 }),
];
const WEST = [
  place('arashi', { name: '아라시야마', lat: 35.017, lng: 135.6715, stayMinutes: 90 }),
  place('tenryu', { name: '덴류지', lat: 35.0157, lng: 135.6738 }),
];

describe('josa', () => {
  it('받침에 맞춰 조사를 골라요', () => {
    expect(josa('기요미즈데라', '와/과')).toBe('기요미즈데라와');
    expect(josa('니시키 시장', '와/과')).toBe('니시키 시장과');
    expect(josa('서울', '으로/로')).toBe('서울로');
    expect(josa('Louvre', '을/를')).toBe('Louvre을(를)');
    expect(josa('Louvre', '와/과')).toBe('Louvre과(와)');
  });
});

describe('dayWindow', () => {
  it('하루 시작·마무리 설정은 없어졌어요: 추천은 늘 09:00–21:00 안에서 빈 자리를 찾아요', () => {
    expect(dayWindow()).toEqual({ start: 540, end: 1260 });
    expect(dayWindow().end).toBeLessThan(LAST_MINUTE);
  });
});

describe('autoSchedule', () => {
  it('모든 장소를 여행 기간·하루 활동 시간 안, 15분 격자에 넣고 날짜를 넘기지 않아요', () => {
    const t = trip({ places: [...EAST, ...WEST] });
    const result = autoSchedule(t, undefined, { makeId });
    expect(result.unplaced).toEqual([]);
    expect(result.schedule).toHaveLength(5);
    for (const entry of result.schedule) {
      expect(entry.date >= t.startDate && entry.date <= t.endDate).toBe(true);
      expect(minutes(entry.start)).toBeGreaterThanOrEqual(540);
      expect(minutes(entry.end)).toBeLessThanOrEqual(1260);
      expect(minutes(entry.end)).toBeGreaterThan(minutes(entry.start));
      expect(onGrid(entry.start)).toBe(true);
      expect(entry.travelSource).toBe('estimated');
    }
    expect(detectConflicts({ ...t, schedule: result.schedule })).toEqual([]);
  });

  it('가까운 곳끼리 같은 날로 모아요 (동쪽 셋 / 서쪽 둘)', () => {
    const t = trip({ places: [EAST[0]!, WEST[0]!, EAST[1]!, WEST[1]!, EAST[2]!] });
    const { schedule } = autoSchedule(t, undefined, { makeId });
    const dateOf = (id: string) => schedule.find((entry) => entry.placeId === id)?.date;
    expect(dateOf('arashi')).toBe(dateOf('tenryu'));
    expect(dateOf('kiyomizu')).toBe(dateOf('sannen'));
    expect(dateOf('kiyomizu')).not.toBe(dateOf('arashi'));
  });

  it('우선순위 1이 먼저 자리를 잡아요 (공간이 하루뿐일 때 3이 빠져요)', () => {
    const t = trip({
      endDate: '2026-11-22',
      // 추천 범위는 09:00–21:00(12시간): 7시간짜리 두 곳은 하루에 다 못 들어가요
      places: [place('low', { priority: 3, stayMinutes: 420 }), place('high', { priority: 1, stayMinutes: 420 })],
    });
    const result = autoSchedule(t, undefined, { makeId });
    expect(result.schedule.map((entry) => entry.placeId)).toEqual(['high']);
    expect(result.unplaced).toEqual([expect.objectContaining({ placeId: 'low', reason: 'no-gap' })]);
  });

  it('고정 일정은 시각·날짜·id·updatedAt까지 그대로 둬요', () => {
    const fixed = item('f1', 'kiyomizu', '2026-11-23', '10:10', '11:40', { fixed: true, travelMinutes: 33, travelSource: 'user' });
    const t = trip({ places: EAST, schedule: [fixed] });
    const result = autoSchedule(t, undefined, { makeId });
    expect(result.schedule.find((entry) => entry.id === 'f1')).toEqual(fixed);
    expect(result.schedule.filter((entry) => entry.placeId === 'kiyomizu')).toHaveLength(1);
    expect(result.summary.kept).toBe(1);
  });

  it('예약 날짜·시각이 있는 장소는 그 시각에 고정으로 넣어요 (격자와 달라도 옮기지 않아요)', () => {
    const reserved = place('dinner', { category: '맛집', reservedDate: '2026-11-23', reservedTime: '18:10', stayMinutes: 90 });
    const t = trip({ places: [...EAST, reserved] });
    const { schedule } = autoSchedule(t, undefined, { makeId });
    const entry = schedule.find((e) => e.placeId === 'dinner');
    expect(entry).toMatchObject({ date: '2026-11-23', start: '18:10', end: '19:40', fixed: true });
  });

  it('예약 날짜만 있으면 그날 안에서 자리를 찾아요', () => {
    const reserved = place('museum', { reservedDate: '2026-11-24' });
    const { schedule } = autoSchedule(trip({ places: [reserved] }), undefined, { makeId });
    expect(schedule[0]?.date).toBe('2026-11-24');
  });

  it('예약 날짜가 여행 기간 밖이면 넣지 않고 이유를 알려요', () => {
    const reserved = place('late', { reservedDate: '2026-12-01', reservedTime: '10:00' });
    const result = autoSchedule(trip({ places: [reserved] }), undefined, { makeId });
    expect(result.schedule).toEqual([]);
    expect(result.unplaced[0]).toMatchObject({ placeId: 'late', reason: 'reservation-outside-trip' });
    expect(result.unplaced[0]?.message).toContain('12월 1일');
  });

  it('영업시간을 지켜요', () => {
    const market = place('market', { openTime: '14:00', closeTime: '16:00', stayMinutes: 60 });
    const { schedule } = autoSchedule(trip({ places: [market] }), undefined, { makeId });
    expect(minutes(schedule[0]!.start)).toBeGreaterThanOrEqual(840);
    expect(minutes(schedule[0]!.end)).toBeLessThanOrEqual(960);
  });

  it('넣을 수 없는 장소는 조용히 버리지 않고 이유와 함께 돌려줘요', () => {
    const t = trip({
      places: [
        place('short-hours', { openTime: '10:00', closeTime: '10:30', stayMinutes: 60 }),
      ],
    });
    const result = autoSchedule(t, undefined, { makeId });
    expect(result.unplaced.map((u) => [u.placeId, u.reason])).toEqual([['short-hours', 'hours-too-short']]);
    expect(result.unplaced.every((u) => u.message.endsWith('요.'))).toBe(true);
  });

  it('하루 최대 장소 수를 넘기지 않아요', () => {
    const many = Array.from({ length: DAILY_CAP + 2 }, (_, index) => place(`p${index}`, { stayMinutes: 30, lat: 35 + index * 0.0005 }));
    const result = autoSchedule(trip({ endDate: '2026-11-22', places: many }), undefined, { makeId });
    expect(result.schedule).toHaveLength(DAILY_CAP);
    expect(result.unplaced).toHaveLength(2);
    expect(result.unplaced[0]?.reason).toBe('days-full');
  });

  it('다시 추천해도 직접 넣은 일정을 말없이 버리지 않아요: 옮김·빠짐을 diff로 알려요', () => {
    const manual = item('m1', 'sannen', '2026-11-24', '19:00', '20:00');
    const duplicate = item('m2', 'sannen', '2026-11-22', '09:00', '10:00');
    const t = trip({ places: EAST, schedule: [manual, duplicate] });
    const result = autoSchedule(t, undefined, { makeId });
    const removedIds = result.diff.removed.map((entry) => entry.id);
    const movedIds = result.diff.moved.map((change) => change.before.id);
    // 같은 장소는 한 번만 남고, 나머지 하나는 removed로 알려요.
    expect(result.schedule.filter((entry) => entry.placeId === 'sannen')).toHaveLength(1);
    expect([...removedIds, ...movedIds, ...result.diff.unchanged.map((entry) => entry.id)].sort()).toEqual(['m1', 'm2']);
    expect(removedIds).toHaveLength(1);
    expect(result.summary.added).toBe(2);
    expect(result.noChange).toBe(false);
  });

  it('직접 입력한 이동 시간은 유지해요', () => {
    const manual = item('m1', 'gion', '2026-11-22', '13:00', '14:00', { travelMinutes: 45, travelSource: 'user' });
    const { schedule } = autoSchedule(trip({ places: EAST, schedule: [manual] }), undefined, { makeId });
    expect(schedule.find((entry) => entry.id === 'm1')).toMatchObject({ travelMinutes: 45, travelSource: 'user' });
  });

  it('한 번 더 추천하면 바뀌는 것이 없어요 (안정적)', () => {
    const t = trip({ places: [...EAST, ...WEST] });
    const first = autoSchedule(t, undefined, { makeId });
    const second = autoSchedule({ ...t, schedule: first.schedule }, undefined, { makeId });
    expect(second.noChange).toBe(true);
  });

  it('여행 중이면 지난 날·지난 시각에는 넣지 않고, 지난 일정은 그대로 둬요', () => {
    // 2026-11-23 12:00 (Asia/Tokyo) = 03:00Z
    const now = new Date('2026-11-23T03:00:00Z');
    const past = item('past', 'gion', '2026-11-22', '10:00', '11:00');
    const t = trip({ places: EAST, schedule: [past] });
    const result = autoSchedule(t, now, { makeId });
    expect(result.schedule.find((entry) => entry.id === 'past')).toEqual(past);
    for (const entry of result.schedule.filter((e) => e.id !== 'past')) {
      expect(entry.date >= '2026-11-23').toBe(true);
      if (entry.date === '2026-11-23') expect(minutes(entry.start)).toBeGreaterThanOrEqual(12 * 60);
    }
  });

  it('여행 시간대가 기기 시간대와 달라도 "오늘"은 여행지 기준이에요', () => {
    // 2026-11-23T14:30Z = 도쿄 11-23 23:30, 뉴욕 11-23 09:30. 도쿄 기준이면 11-23에는 더 넣을 수 없어요.
    const now = new Date('2026-11-23T14:30:00Z');
    const result = autoSchedule(trip({ places: EAST }), now, { makeId });
    expect(result.schedule.every((entry) => entry.date === '2026-11-24')).toBe(true);
    // 하와이 여행이면 같은 순간이 11-23 04:30 → 11-23에도 넣을 수 있어요.
    const honolulu = autoSchedule(trip({ timezone: 'Pacific/Honolulu', places: EAST }), now, { makeId });
    expect(honolulu.schedule.some((entry) => entry.date === '2026-11-23')).toBe(true);
  });

  it('월말·윤년을 넘는 여행도 날짜를 정확히 나눠요 (2028-02-28 ~ 03-01)', () => {
    const t = trip({ startDate: '2028-02-28', endDate: '2028-03-01', places: [...EAST, ...WEST, place('far', { lat: 35.2, lng: 135.9 })] });
    const { schedule, unplaced } = autoSchedule(t, undefined, { makeId });
    expect(unplaced).toEqual([]);
    const dates = new Set(schedule.map((entry) => entry.date));
    for (const date of dates) expect(['2028-02-28', '2028-02-29', '2028-03-01']).toContain(date);
    expect(dates.size).toBeGreaterThanOrEqual(2);
  });

  it('연말을 넘는 여행 (12-31 ~ 01-01)', () => {
    const t = trip({ startDate: '2026-12-31', endDate: '2027-01-01', places: [...EAST, ...WEST] });
    const { schedule } = autoSchedule(t, undefined, { makeId });
    expect(schedule.every((entry) => entry.date === '2026-12-31' || entry.date === '2027-01-01')).toBe(true);
  });

  it('예전에 저장한 하루 시작·마무리(22:00–02:00)는 쓰지 않고 09:00–21:00 안에 넣어요', () => {
    const t = trip({ endDate: '2026-11-22', dayStart: '22:00', dayEnd: '02:00', places: [place('a', { stayMinutes: 60 }), place('b', { stayMinutes: 60 })] });
    const result = autoSchedule(t, undefined, { makeId });
    expect(result.schedule).toHaveLength(2);
    expect(Math.min(...result.schedule.map((entry) => minutes(entry.start)))).toBeGreaterThanOrEqual(9 * 60);
    expect(Math.max(...result.schedule.map((entry) => minutes(entry.end)))).toBeLessThanOrEqual(Math.min(21 * 60, LAST_MINUTE));
    expect(result.unplaced).toHaveLength(0);
  });
});

describe('detectConflicts', () => {
  const codes = (t: Trip) => detectConflicts(t).map((conflict) => conflict.code);

  it('겹침', () => {
    const t = trip({ places: EAST, schedule: [item('a', 'kiyomizu', '2026-11-22', '10:00', '11:30'), item('b', 'sannen', '2026-11-22', '11:00', '12:00')] });
    const conflicts = detectConflicts(t);
    expect(conflicts[0]).toMatchObject({ code: 'overlap', itemIds: ['a', 'b'], severity: 'error', message: '기요미즈데라와 산넨자카 시간이 겹쳐요.' });
    expect(conflictsByItem(conflicts).get('b')).toHaveLength(1);
  });

  it('숙소 체크인·체크아웃과 겹치는 건 충돌이 아니에요 (숙소를 잡아 두고 다른 일정을 보러 가요)', () => {
    const places = EAST.map((place) => (place.id === 'sannen' ? { ...place, category: '숙소' as const } : place));
    const t = trip({ places, schedule: [item('a', 'kiyomizu', '2026-11-22', '10:00', '11:30'), item('b', 'sannen', '2026-11-22', '11:00', '11:30')] });
    expect(codes(t)).not.toContain('overlap');
  });

  it('이동 시간 부족: 추정이면 "추정", 직접 입력이면 "직접 입력"이라고 말해요', () => {
    const base = [item('a', 'kiyomizu', '2026-11-22', '10:00', '11:00'), item('b', 'arashi', '2026-11-22', '11:05', '12:00')];
    const estimated = detectConflicts(trip({ places: [...EAST, ...WEST], schedule: base }));
    expect(estimated[0]).toMatchObject({ code: 'travel-short', severity: 'warn' });
    expect(estimated[0]?.message).toContain('추정');
    const user = detectConflicts(trip({ places: [...EAST, ...WEST], schedule: [base[0]!, { ...base[1]!, travelMinutes: 30, travelSource: 'user' }] }));
    expect(user[0]).toMatchObject({ code: 'travel-short', severity: 'error' });
    expect(user[0]?.message).toContain('직접 입력 30분');
  });

  it('여행 기간 밖 · 끝이 시작보다 빠름 · 장소 없음 (하루 활동 시간 밖은 더 이상 알리지 않아요)', () => {
    const t = trip({
      places: EAST,
      schedule: [
        item('early', 'kiyomizu', '2026-11-22', '07:00', '08:00'),
        item('outside', 'sannen', '2026-11-30', '10:00', '11:00'),
        item('bad', 'gion', '2026-11-23', '23:00', '01:00'),
        item('ghost', 'nope', '2026-11-24', '10:00', '11:00'),
      ],
    });
    expect(codes(t).sort()).toEqual(['invalid-time', 'missing-place', 'outside-trip'].sort());
  });

  it('영업시간 밖: 확인 안 된 영업시간이면 따로 표시해요', () => {
    const unverified = place('m', { name: '니시키 시장', openTime: '10:00', closeTime: '18:00' });
    const t = trip({ places: [unverified], schedule: [item('a', 'm', '2026-11-22', '09:00', '10:00')] });
    expect(detectConflicts(t)[0]).toMatchObject({ code: 'outside-hours-unverified', severity: 'warn' });
    expect(detectConflicts(t)[0]?.message).toContain('확인 안 된 영업시간');
    const verified = trip({ places: [{ ...unverified, hoursVerified: true }], schedule: t.schedule });
    expect(detectConflicts(verified)[0]).toMatchObject({ code: 'outside-hours', severity: 'error' });
  });

  it('예약과 일정이 다르거나 예약이 일정에 없으면 알려요', () => {
    const reserved = place('r', { name: '료칸 저녁', reservedDate: '2026-11-23', reservedTime: '18:00' });
    expect(codes(trip({ places: [reserved] }))).toEqual(['reservation-unscheduled']);
    const mismatch = trip({ places: [reserved], schedule: [item('a', 'r', '2026-11-23', '19:00', '20:00')] });
    const conflict = detectConflicts(mismatch)[0];
    expect(conflict).toMatchObject({ code: 'reservation-mismatch', itemIds: ['a'] });
    expect(conflict?.message).toBe('료칸 저녁 예약은 11월 23일 18:00인데 일정은 11월 23일 19:00이에요.');
    const ok = trip({ places: [reserved], schedule: [item('a', 'r', '2026-11-23', '18:00', '19:00')] });
    expect(detectConflicts(ok)).toEqual([]);
  });

  it('충돌 key는 같은 입력에 늘 같아요', () => {
    const t = trip({ places: EAST, schedule: [item('a', 'kiyomizu', '2026-11-22', '10:00', '11:30'), item('b', 'sannen', '2026-11-22', '11:00', '12:00')] });
    expect(detectConflicts(t).map((c) => c.key)).toEqual(detectConflicts(structuredClone(t)).map((c) => c.key));
  });
});

describe('편집 도우미', () => {
  const day = (t: Trip, date: string) => t.schedule.filter((entry) => entry.date === date).sort((a, b) => a.start.localeCompare(b.start));
  const base = () =>
    trip({
      places: EAST,
      schedule: [
        item('a', 'kiyomizu', '2026-11-22', '09:00', '10:30'),
        item('b', 'sannen', '2026-11-22', '11:00', '12:00'),
        item('c', 'gion', '2026-11-22', '13:00', '14:00'),
      ],
    });

  it('moveItem: 위로 옮기면 순서가 바뀌고 뒤 일정을 다시 이어 붙여요(바뀐 일정을 알려요)', () => {
    const result = moveItem(base(), 'c', 'up');
    expect(result.error).toBeUndefined();
    expect(day(result.trip, '2026-11-22').map((entry) => entry.id)).toEqual(['a', 'c', 'b']);
    expect(result.changed.map((entry) => entry.id).sort()).toEqual(['b', 'c']);
    // 첫 일정은 그대로
    expect(result.trip.schedule.find((entry) => entry.id === 'a')?.start).toBe('09:00');
    expect(detectConflicts(result.trip).filter((c) => c.code === 'overlap')).toEqual([]);
  });

  it('moveItem: 맨 위·고정 일정은 옮기지 않고 이유를 알려요', () => {
    expect(moveItem(base(), 'a', 'up').error?.code).toBe('edge');
    const pinned = setItemFixed(base(), 'b', true);
    expect(moveItem(pinned, 'b', 'down').error?.code).toBe('fixed');
  });

  it('reorderDay: 고정 일정은 시각 그대로 두고 그 앞뒤로 흘려 넣어요', () => {
    const t = setItemFixed(base(), 'b', true);
    const result = reorderDay(t, '2026-11-22', ['c', 'a']);
    const b = result.trip.schedule.find((entry) => entry.id === 'b');
    expect(b).toMatchObject({ start: '11:00', end: '12:00', fixed: true });
    expect(detectConflicts(result.trip).filter((c) => c.code === 'overlap')).toEqual([]);
  });

  it('moveItemToDate: 다른 날의 빈 자리로 옮기고 원래 날 일정은 그대로 둬요', () => {
    const result = moveItemToDate(base(), 'b', '2026-11-23');
    expect(result.trip.schedule.find((entry) => entry.id === 'b')).toMatchObject({ date: '2026-11-23', start: '09:00', end: '10:00' });
    expect(result.trip.schedule.find((entry) => entry.id === 'c')?.start).toBe('13:00');
    expect(moveItemToDate(base(), 'b', '2026-12-01').error?.code).toBe('outside-trip');
  });

  it('moveItemToDate: 고정 일정은 같은 시각으로 날짜만 바꿔요', () => {
    const t = setItemFixed(base(), 'c', true);
    expect(moveItemToDate(t, 'c', '2026-11-24').trip.schedule.find((entry) => entry.id === 'c')).toMatchObject({ date: '2026-11-24', start: '13:00' });
  });

  it('setItemTime: 사용자가 정한 시각 그대로, 겹치게 된 뒤 일정만 필요한 만큼 밀어요', () => {
    const result = setItemTime(base(), 'a', { start: '10:00' });
    expect(result.trip.schedule.find((entry) => entry.id === 'a')).toMatchObject({ start: '10:00', end: '11:30' });
    const b = result.trip.schedule.find((entry) => entry.id === 'b')!;
    expect(minutes(b.start)).toBeGreaterThanOrEqual(minutes('11:30'));
    expect(onGrid(b.start)).toBe(true);
    expect(result.changed.map((entry) => entry.id)).toContain('b');
    // c는 이미 충분히 떨어져 있으면 그대로
    expect(result.trip.schedule.find((entry) => entry.id === 'c')?.start).toBe('13:00');
  });

  it('setItemTime: 날짜를 넘기는 시각은 거절해요', () => {
    const result = setItemTime(base(), 'a', { start: '23:30' });
    expect(result.error?.code).toBe('invalid');
    expect(result.trip).toEqual(base());
  });

  it('setItemTime: 고정 일정은 밀지 않아요', () => {
    const t = setItemFixed(base(), 'b', true);
    const result = setItemTime(t, 'a', { start: '10:30' });
    expect(result.trip.schedule.find((entry) => entry.id === 'b')).toMatchObject({ start: '11:00' });
    expect(detectConflicts(result.trip).some((c) => c.code === 'overlap')).toBe(true);
  });

  it('addPlaceToSchedule: 빈 자리 · 예약 시각 · 기간 밖', () => {
    const t = trip({ places: [...EAST, place('dinner', { reservedDate: '2026-11-22', reservedTime: '18:00' })], schedule: base().schedule });
    const added = addPlaceToSchedule(t, 'gion', '2026-11-23', { makeId });
    expect(added.item).toMatchObject({ date: '2026-11-23', start: '09:00', fixed: false });
    const reserved = addPlaceToSchedule(t, 'dinner', '2026-11-22', { makeId });
    expect(reserved.item).toMatchObject({ start: '18:00', fixed: true });
    expect(addPlaceToSchedule(t, 'gion', '2026-11-21').error?.code).toBe('outside-trip');
  });

  describe('insertPlaceAt (자리에 끼워 넣기)', () => {
    const tea = (patch: Partial<Place> = {}) => place('tea', { name: '찻집', lat: 34.996, lng: 135.782, stayMinutes: 30, ...patch });
    const withWish = (patch: Partial<Place> = {}) => trip({ places: [...EAST, tea(patch)], schedule: base().schedule });
    const overlaps = (value: Trip) => detectConflicts(value).filter((conflict) => conflict.code === 'overlap');

    it('가운데 자리: 앞 일정 뒤에 시작하고 뒤 일정은 겹치지 않을 만큼만 밀어요', () => {
      const result = insertPlaceAt(withWish(), 'tea', '2026-11-22', 1, { makeId });
      expect(result.error).toBeUndefined();
      const order = day(result.trip, '2026-11-22').map((entry) => (entry.placeId === 'tea' ? 'tea' : entry.id));
      expect(order).toEqual(['a', 'tea', 'b', 'c']);
      expect(minutes(result.item?.start ?? '00:00')).toBeGreaterThanOrEqual(minutes('10:30'));
      expect(result.item?.timeSource).toBeUndefined();
      expect(result.fits).toBe(true);
      // b(11:00)는 찻집 뒤로 밀리고, 이미 떨어진 c(13:00)는 그대로예요
      expect(result.changed.map((entry) => entry.id)).toEqual(['b']);
      expect(result.trip.schedule.find((entry) => entry.id === 'c')?.start).toBe('13:00');
      expect(overlaps(result.trip)).toEqual([]);
    });

    it('맨 앞: 첫 일정이 늦으면 하루 시작에, 이르면 그 앞에 들어갈 만큼 일찍 넣어요', () => {
      const early = insertPlaceAt(withWish(), 'tea', '2026-11-22', 0, { makeId });
      expect(day(early.trip, '2026-11-22')[0]?.placeId).toBe('tea');
      expect(minutes(early.item?.start ?? '23:59')).toBeLessThanOrEqual(minutes('09:00'));
      expect(early.changed).toEqual([]);
      expect(overlaps(early.trip)).toEqual([]);
      const late = trip({ places: [...EAST, tea()], schedule: [item('z', 'gion', '2026-11-22', '15:00', '16:00')] });
      expect(insertPlaceAt(late, 'tea', '2026-11-22', 0, { makeId }).item?.start).toBe('09:00');
    });

    it('맨 뒤: 앞에 빈 시간이 있어도 마지막 일정 뒤에, 빈 날은 첫 빈 자리에 넣어요', () => {
      const end = insertPlaceAt(withWish(), 'tea', '2026-11-22', 3, { makeId });
      const last = day(base(), '2026-11-22').at(-1);
      expect(minutes(end.item?.start ?? '00:00')).toBeGreaterThanOrEqual(minutes(last?.end ?? '00:00'));
      expect(end.changed).toEqual([]);
      expect(insertPlaceAt(withWish(), 'tea', '2026-11-22', 99, { makeId }).item?.start).toBe(end.item?.start);
      expect(insertPlaceAt(withWish(), 'tea', '2026-11-23', 0, { makeId }).item).toMatchObject({ date: '2026-11-23', start: '09:00' });
    });

    it('고정 일정은 밀지 않고, 겹치면 fits로 알려요', () => {
      const t = setItemFixed(withWish({ stayMinutes: 90 }), 'b', true);
      const result = insertPlaceAt(t, 'tea', '2026-11-22', 1, { makeId });
      expect(result.trip.schedule.find((entry) => entry.id === 'b')).toMatchObject({ start: '11:00', fixed: true });
      expect(result.changed.map((entry) => entry.id)).not.toContain('b');
      expect(result.fits).toBe(false);
    });

    it('하루 끝에 걸려 더 밀 수 없는 일정(취침)은 앞당기지 않고 그대로 둬요', () => {
      const t = trip({
        places: [place('dinner'), place('sleep', { stayMinutes: 79 }), place('show', { stayMinutes: 90 })],
        schedule: [item('s1', 'dinner', '2026-11-22', '20:00', '22:00'), item('s2', 'sleep', '2026-11-22', '22:40', '23:59')],
      });
      const result = insertPlaceAt(t, 'show', '2026-11-22', 1);
      expect(result.item?.start).toBe('22:00');
      expect(result.changed).toEqual([]);
      expect(result.trip.schedule.find((entry) => entry.id === 's2')).toMatchObject({ start: '22:40', end: '23:59' });
      expect(result.fits).toBe(false);
    });

    it('예약 시각에 다른 일정이 있으면 겹친다고 알려요', () => {
      const t = trip({
        places: [place('a'), place('booked', { reservedDate: '2026-11-22', reservedTime: '10:30' })],
        schedule: [item('s1', 'a', '2026-11-22', '10:00', '11:00')],
      });
      expect(insertPlaceAt(t, 'booked', '2026-11-22', 1)).toMatchObject({ fits: false, item: { start: '10:30', fixed: true } });
      expect(previewPlaceAt(t, 'booked', '2026-11-22', 1)?.fits).toBe(false);
    });

    it('문 여는 시각까지 기다려도 뒤 일정이 밀리지 않으면 그때 시작해요', () => {
      const wide = [item('x', 'gion', '2026-11-22', '09:00', '10:00'), item('y', 'gion', '2026-11-22', '15:00', '16:00')];
      const waits = trip({ places: [...EAST, tea({ openTime: '12:00', closeTime: '18:00' })], schedule: wide });
      expect(insertPlaceAt(waits, 'tea', '2026-11-22', 1, { makeId }).item?.start).toBe('12:00');
      const tight = trip({ places: [...EAST, tea({ openTime: '14:50', closeTime: '18:00' })], schedule: wide });
      expect(minutes(insertPlaceAt(tight, 'tea', '2026-11-22', 1, { makeId }).item?.start ?? '23:59')).toBeLessThan(minutes('12:00'));
    });

    it('예약 시각이 있는 장소는 예약 시각에 고정으로, 기간 밖 날짜·없는 장소는 거절해요', () => {
      const t = trip({ places: [...EAST, place('dinner', { reservedDate: '2026-11-22', reservedTime: '18:00' })], schedule: base().schedule });
      expect(insertPlaceAt(t, 'dinner', '2026-11-22', 0, { makeId }).item).toMatchObject({ start: '18:00', fixed: true });
      expect(insertPlaceAt(withWish(), 'tea', '2026-11-21', 0).error?.code).toBe('outside-trip');
      expect(insertPlaceAt(withWish(), 'nope', '2026-11-22', 1).error?.code).toBe('not-found');
    });

    it('previewPlaceAt: 저장하지 않고 들어갈 시각과 밀리는 일정을 알려 줘요', () => {
      const t = withWish();
      const between = previewPlaceAt(t, 'tea', '2026-11-22', 1);
      const real = insertPlaceAt(t, 'tea', '2026-11-22', 1, { makeId });
      expect(between).toMatchObject({ start: real.item?.start, end: real.item?.end, pushed: 1, fits: true });
      expect(between?.maxDelay).toBeGreaterThan(0);
      const free = previewPlaceAt(t, 'tea', '2026-11-22', null);
      expect(free).toMatchObject({ start: addPlaceToSchedule(t, 'tea', '2026-11-22', { makeId }).item?.start, pushed: 0, maxDelay: 0 });
      expect(previewPlaceAt(t, 'nope', '2026-11-22', null)).toBeNull();
      expect(t.schedule).toHaveLength(base().schedule.length);
    });

    it('pushSummary: 머무는 시간을 늘렸을 때 밀리는 일정만 세고, 줄이면 0이에요', () => {
      const t = withWish();
      const longer = setItemTime(t, 'a', { stayMinutes: 150 });
      expect(pushSummary(longer, 'a').pushed).toBeGreaterThan(0);
      expect(pushSummary(longer, 'a').maxDelay).toBeGreaterThan(0);
      expect(pushSummary(setItemTime(t, 'a', { stayMinutes: 60 }), 'a')).toEqual({ pushed: 0, maxDelay: 0 });
    });
  });

  it('findSlot: 일정 사이 빈 시간을 찾아요', () => {
    const slot = findSlot(base(), '2026-11-22', 'gion', 30);
    expect(slot.fits).toBe(true);
    expect(minutes('09:00') <= slot.start).toBe(true);
  });

  it('removeItem은 지운 일정을 돌려줘요', () => {
    const result = removeItem(base(), 'b');
    expect(result.removed?.id).toBe('b');
    expect(result.trip.schedule).toHaveLength(2);
  });

  it('setItemTravel: 직접 입력 ↔ 추정', () => {
    const user = setItemTravel(base(), 'b', 25);
    expect(user.schedule.find((entry) => entry.id === 'b')).toMatchObject({ travelMinutes: 25, travelSource: 'user' });
    expect(displayTravel(user, user.schedule.find((entry) => entry.id === 'b')!)).toEqual({ minutes: 25, source: 'user' });
    const estimated = setItemTravel(user, 'b', null);
    expect(estimated.schedule.find((entry) => entry.id === 'b')?.travelSource).toBe('estimated');
  });
});

describe('모르는 이동 시간 (AC-ID3-1: 시간을 지어내지 않아요)', () => {
  const noCoords = (id: string) => place(id, { lat: undefined, lng: undefined });
  const osaka = place('osaka', { lat: 34.69, lng: 135.5 });
  const tokyo = place('tokyo', { lat: 35.68, lng: 139.76 });

  it('좌표가 없거나 50km를 넘으면 displayTravel은 minutes: null (추정)', () => {
    const t = trip({ places: [noCoords('a'), noCoords('b')], schedule: [item('s1', 'a', '2026-11-22', '09:00', '10:00'), item('s2', 'b', '2026-11-22', '11:00', '12:00')] });
    expect(displayTravel(t, t.schedule[1]!)).toEqual({ minutes: null, source: 'estimated' });
    const far = trip({ places: [tokyo, osaka], schedule: [item('s1', 'tokyo', '2026-11-22', '09:00', '10:00'), item('s2', 'osaka', '2026-11-22', '15:00', '16:00')] });
    expect(displayTravel(far, far.schedule[1]!)).toEqual({ minutes: null, source: 'estimated' });
  });

  it('직접 입력한 이동은 좌표가 없어도 그 값을 써요', () => {
    const t = trip({ places: [noCoords('a'), noCoords('b')], schedule: [item('s1', 'a', '2026-11-22', '09:00', '10:00'), item('s2', 'b', '2026-11-22', '10:10', '11:00', { travelMinutes: 30, travelSource: 'user' })] });
    expect(displayTravel(t, t.schedule[1]!)).toEqual({ minutes: 30, source: 'user' });
    expect(detectConflicts(t)).toMatchObject([{ code: 'travel-short', severity: 'error' }]);
  });

  it('모르는 이동으로 "이동 시간 부족"을 지어내지 않고, 실제 겹침은 그대로 알려요', () => {
    const backToBack = trip({ places: [noCoords('a'), noCoords('b')], schedule: [item('s1', 'a', '2026-11-22', '09:00', '10:00'), item('s2', 'b', '2026-11-22', '10:00', '11:00')] });
    expect(detectConflicts(backToBack)).toEqual([]);
    const overlapping = trip({ places: [noCoords('a'), noCoords('b')], schedule: [item('s1', 'a', '2026-11-22', '09:00', '10:30'), item('s2', 'b', '2026-11-22', '10:00', '11:00')] });
    expect(detectConflicts(overlapping).map((c) => c.code)).toEqual(['overlap']);
    const far = trip({ places: [tokyo, osaka], schedule: [item('s1', 'tokyo', '2026-11-22', '09:00', '10:00'), item('s2', 'osaka', '2026-11-22', '10:00', '11:00')] });
    expect(detectConflicts(far)).toEqual([]);
  });

  it('배치에서는 0분으로 보고 바로 다음 격자에 놓아요 (화면이 확인 필요로 알려요)', () => {
    const t = trip({ places: [noCoords('a'), { ...noCoords('b'), name: 'b' }], schedule: [] });
    const result = autoSchedule(t, undefined, { makeId: (() => { let n = 0; return () => `n${n++}`; })() });
    const day = result.schedule.filter((entry) => entry.date === result.schedule[0]?.date);
    if (day.length === 2) expect(timeToMinutes(day[1]!.start)).toBe(timeToMinutes(day[0]!.end));
    expect(result.schedule.every((entry) => entry.travelMinutes === 0)).toBe(true);
  });

  it('먼 곳(도쿄·오사카)은 비용이 커서 가능하면 다른 날로 나눠요', () => {
    const result = autoSchedule(trip({ places: [tokyo, osaka], schedule: [] }), undefined, { makeId: (() => { let n = 0; return () => `n${n++}`; })() });
    const dates = result.schedule.map((entry) => entry.date);
    expect(new Set(dates).size).toBe(2);
  });
});

describe('영업시간 확인 안 됨 (AC-ID3-2)', () => {
  it('영업시간이 없거나 확인 안 됐으면 true, 확인된 영업시간이나 숙소는 false', () => {
    expect(hoursUnconfirmed(place('a'))).toBe(true);
    expect(hoursUnconfirmed(place('a', { openTime: '09:00', closeTime: '18:00', hoursVerified: false }))).toBe(true);
    expect(hoursUnconfirmed(place('a', { openTime: '09:00', closeTime: '18:00', hoursVerified: true }))).toBe(false);
    expect(hoursUnconfirmed(place('a', { category: '숙소' }))).toBe(false);
    expect(hoursUnconfirmed(undefined)).toBe(false);
  });
});

describe('recommendationReport (AC-ID3-6 배너 숫자)', () => {
  it('배치·추정 이동·이동 확인 필요·영업시간 확인 안 됨·못 넣은 곳을 세요', () => {
    const t = trip({
      places: [
        place('a', { lat: 35.0, lng: 135.77, openTime: '08:00', closeTime: '20:00', hoursVerified: true }),
        place('b', { lat: 35.001, lng: 135.771 }),
        place('c', { lat: undefined, lng: undefined, openTime: '09:00', closeTime: '18:00', hoursVerified: true }),
        place('long', { stayMinutes: 600 }),
      ],
      startDate: '2026-11-22',
      endDate: '2026-11-22',
      dayEnd: '18:00',
      schedule: [],
    });
    const result = autoSchedule(t, undefined, { makeId: (() => { let n = 0; return () => `n${n++}`; })() });
    const report = recommendationReport(t, result);
    expect(report).toMatchObject({ placed: 3, added: 3, moved: 0, kept: 0, unplaced: 1, unconfirmedHours: 1 });
    expect(report.estimatedTravel + report.unknownTravel).toBe(2);
    expect(report.unknownTravel).toBeGreaterThanOrEqual(1);
  });
});
