import { describe, expect, it } from 'vitest';
import { blockDefaultEnd, blockItems, blockPlace, dayAgenda, defaultStayDates, flightEntries, flightInputOf, flightLegs, freeGaps, isFramePlace, itemDisplayName, overlappingStays, renameScheduleItem, setItemLocation, stayDatesOf, stayEntries, stayRoleOf, suggestForGap, windowOf } from '@/domain/dayPlan';
import { tripSchema, type Trip } from '@/domain/types';

const STAMP = '2026-11-27T00:00:00.000Z';
const base = tripSchema.parse({
  id: 'tr1',
  name: '보홀',
  destinations: [{ city: '보홀', country: '필리핀' }],
  startDate: '2026-12-14',
  endDate: '2026-12-17',
  timezone: 'Asia/Manila',
  dayStart: '07:00',
  dayEnd: '21:00',
  createdAt: STAMP,
  updatedAt: STAMP,
});
const withFlights = (): Trip => {
  const go = flightEntries({ number: '7c 2307', from: '인천', to: '보홀', depDate: '2026-12-14', depTime: '06:30', arrDate: '2026-12-14', arrTime: '10:00' }, STAMP);
  const back = flightEntries({ number: '7C2308', from: '보홀', to: '인천', depDate: '2026-12-17', depTime: '16:00', arrDate: '2026-12-17', arrTime: '21:30' }, STAMP);
  return { ...base, places: [go.place, back.place], schedule: [...go.items, ...back.items] };
};

describe('여행 뼈대', () => {
  it('항공편은 편명을 정리하고 고정 일정으로 들어가요 (자정을 넘기면 둘로)', () => {
    const { place, items } = flightEntries({ number: '7c 2307', from: '인천', to: '보홀', depDate: '2026-12-14', depTime: '21:00', arrDate: '2026-12-15', arrTime: '01:10' }, STAMP);
    expect(place.name).toBe('✈ 7C2307 인천 → 보홀');
    expect(place.providerId).toBe('flight:7C2307:2026-12-14');
    expect(items.map((item) => [item.date, item.start, item.end, item.fixed])).toEqual([
      ['2026-12-14', '21:00', '23:59', true],
      ['2026-12-15', '00:00', '01:10', true],
    ]);
  });
  it('넣어 둔 항공편은 입력값으로 되돌릴 수 있고(공항 이름에 괄호·공백이 있어도), 가는 편·오는 편으로 나뉘어요', () => {
    const go = flightEntries({ number: 'ke703', from: 'Seoul (ICN)', to: 'Tokyo (NRT)', depDate: '2026-12-14', depTime: '10:00', arrDate: '2026-12-14', arrTime: '12:25' }, STAMP);
    expect(flightInputOf(go.place)).toEqual({ number: 'KE703', from: 'Seoul (ICN)', to: 'Tokyo (NRT)', depDate: '2026-12-14', depTime: '10:00', arrDate: '2026-12-14', arrTime: '12:25' });
    const trip = withFlights();
    const [first, second] = trip.places;
    // 넣은 순서와 상관없이 출발 순서로 나눠요
    expect(flightLegs([second!, first!], trip)).toEqual({ out: first, back: second, others: [] });
    // 한 편만 있으면 마지막 날 출발일 때만 오는 편
    expect(flightLegs([second!], trip)).toEqual({ back: second, others: [] });
    expect(flightLegs([first!], trip)).toEqual({ out: first, others: [] });
    expect(flightInputOf({ name: '기요미즈데라', note: '', providerId: 'sample:1' })).toBeNull();
  });
  it('편명을 몰라도 직접 적은 시각만으로 항공편이 되고, 다시 열면 편명은 빈 칸이에요', () => {
    const { place, items } = flightEntries({ number: ' ', from: '부산', to: '보홀', depDate: '2026-12-14', depTime: '21:05', arrDate: '2026-12-15', arrTime: '00:45' }, STAMP);
    expect(place.name).toBe('✈ 부산 → 보홀');
    expect(place.providerId).toBe('flight:-:2026-12-14:21:05');
    expect(items.map((item) => [item.date, item.start, item.end])).toEqual([
      ['2026-12-14', '21:05', '23:59'],
      ['2026-12-15', '00:00', '00:45'],
    ]);
    expect(flightInputOf(place)).toEqual({ number: '', from: '부산', to: '보홀', depDate: '2026-12-14', depTime: '21:05', arrDate: '2026-12-15', arrTime: '00:45' });
  });
  it('숙소 체크인·체크아웃은 고른 날짜에 30분 고정 일정 (여행 전체가 아니어도 돼요)', () => {
    expect(stayEntries('pl_stay', { inDate: '2026-12-14', checkIn: '15:00', outDate: '2026-12-17', checkOut: '11:00' }, STAMP).map((item) => [item.date, item.start, item.end])).toEqual([
      ['2026-12-14', '15:00', '15:30'],
      ['2026-12-17', '11:00', '11:30'],
    ]);
    // 4일 중 하루만: 12/15 체크인 → 12/16 체크아웃
    expect(stayEntries('pl_stay', { inDate: '2026-12-15', checkIn: '15:00', outDate: '2026-12-16', checkOut: '11:00' }, STAMP).map((item) => [item.date, item.start])).toEqual([
      ['2026-12-15', '15:00'],
      ['2026-12-16', '11:00'],
    ]);
  });
  it('숙소 날짜: 기본은 다른 숙소의 체크아웃 날부터 1박, 밤이 겹치면 알려 줘요', () => {
    const resort = { ...withFlights().places[0]!, id: 'pl_resort', name: '헤난 리조트', category: '숙소' as const, providerId: undefined };
    const trip = { ...base, places: [resort], schedule: stayEntries('pl_resort', { inDate: '2026-12-14', checkIn: '15:00', outDate: '2026-12-15', checkOut: '11:00' }, STAMP) };
    expect(stayDatesOf(trip, 'pl_resort')).toEqual({ inDate: '2026-12-14', checkIn: '15:00', outDate: '2026-12-15', checkOut: '11:00' });
    expect(defaultStayDates(trip)).toEqual({ inDate: '2026-12-15', outDate: '2026-12-16' });
    // 체크아웃 날 = 다른 숙소 체크인 날은 겹치지 않아요
    expect(overlappingStays(trip, '2026-12-15', '2026-12-17')).toEqual([]);
    expect(overlappingStays(trip, '2026-12-14', '2026-12-16')).toEqual(['헤난 리조트']);
    expect(defaultStayDates(base)).toEqual({ inDate: '2026-12-14', outDate: '2026-12-15' });
  });
  it('숙소 일정 이름에는 체크인·체크아웃이 붙어요 (가장 이른 것 = 체크인, 가장 늦은 것 = 체크아웃)', () => {
    const resort = { ...withFlights().places[0]!, id: 'pl_resort', name: '선사이드 호텔', category: '숙소' as const, providerId: undefined };
    const items = stayEntries('pl_resort', { inDate: '2026-12-15', checkIn: '01:00', outDate: '2026-12-16', checkOut: '11:00' }, STAMP);
    const trip = { ...base, places: [resort], schedule: items };
    expect(items.map((item) => stayRoleOf(trip, item))).toEqual(['체크인', '체크아웃']);
    expect(items.map((item) => itemDisplayName(trip, item))).toEqual(['선사이드 호텔 체크인', '선사이드 호텔 체크아웃']);
    expect(stayRoleOf(trip, { placeId: 'nope', date: '2026-12-15', start: '01:00' })).toBeNull();
  });
});

describe('빈 시간', () => {
  it('도착일은 도착 1시간 뒤부터, 출발일은 출발 2시간 30분 전까지', () => {
    const trip = withFlights();
    // 도착일: 이른 아침(earlyFrom) 없음 · 오전/오후/저녁으로 나눠요
    expect(freeGaps(trip, '2026-12-14')).toEqual([
      { from: '11:00', to: '12:00', slot: '오전' },
      { from: '12:00', to: '18:00', slot: '오후' },
      { from: '18:00', to: '22:00', slot: '저녁' },
    ]);
    expect(freeGaps(trip, '2026-12-17')).toEqual([
      { from: '08:00', to: '12:00', slot: '오전', earlyFrom: '06:00' },
      { from: '12:00', to: '13:30', slot: '오후' },
    ]);
  });
  it('하루를 09–21 같은 여행 설정 시각으로 묶지 않아요 (보통 활동 시간 08–22시)', () => {
    const trip = { ...base, dayStart: '09:00', dayEnd: '21:00', schedule: [{ id: 's1', placeId: 'p', date: '2026-12-15', start: '10:00', end: '12:00', fixed: false, travelMinutes: 0, travelSource: 'estimated' as const, updatedAt: STAMP }] };
    expect(freeGaps(trip, '2026-12-15').map((gap) => `${gap.from}-${gap.to} ${gap.slot}`)).toEqual(['08:00-10:00 오전', '12:00-18:00 오후', '18:00-22:00 저녁']);
  });
  it('밤 비행(월 21:05 출발 → 화 00:55 도착): 출발일은 추천 없음, 도착일은 쉬고 10시부터', () => {
    const night = flightEntries({ number: 'LJ081', from: '인천', to: '보홀', depDate: '2026-12-14', depTime: '21:05', arrDate: '2026-12-15', arrTime: '00:55' }, STAMP);
    const trip = { ...base, places: [night.place], schedule: night.items };
    expect(freeGaps(trip, '2026-12-14')).toEqual([]);
    expect(freeGaps(trip, '2026-12-15')[0]).toEqual({ from: '10:00', to: '12:00', slot: '오전' });
  });
  it('하루 24시간 목록: 밤 비행 출발일은 "출발 전", 도착일은 도착 뒤 쉬는 시간 → 10시부터 비어 있어요 → 밤', () => {
    const night = flightEntries({ number: 'LJ081', from: '인천', to: '보홀', depDate: '2026-12-14', depTime: '21:05', arrDate: '2026-12-15', arrTime: '00:55' }, STAMP);
    const trip = { ...base, places: [night.place], schedule: night.items };
    const describe = (date: string) =>
      dayAgenda(trip, date, trip.schedule.filter((item) => item.date === date)).map((entry) => (entry.kind === 'item' ? `일정 ${entry.item.start}–${entry.item.end}` : `${entry.from}–${entry.to} ${entry.label}${entry.open ? ' ›' : ''}`));
    expect(describe('2026-12-14')).toEqual(['00:00–21:05 출발 전', '일정 21:05–23:59']);
    expect(describe('2026-12-15')).toEqual(['일정 00:00–00:55', '00:55–10:00 도착 뒤 쉬는 시간', '10:00–22:00 비어 있어요 ›', '22:00–24:00 밤']);
    // 아무것도 없는 날: 밤 → 08–22시 비어 있어요 → 밤
    expect(describe('2026-12-16')).toEqual(['00:00–08:00 밤', '08:00–22:00 비어 있어요 ›', '22:00–24:00 밤']);
  });
  it('빠른 채우기: 종류마다 장소 하나를 다시 쓰고, 취침은 자정을 넘겨 이튿날까지 넣어요', () => {
    const meal = blockPlace([], 'meal', STAMP);
    expect(meal).toMatchObject({ name: '식사', category: '맛집', providerId: 'block:meal' });
    expect(blockPlace([meal], 'meal', STAMP)).toBe(meal);
    expect(isFramePlace(meal)).toBe(true);
    expect(blockItems('pl', '2026-12-15', '23:00', '07:00', STAMP).map((item) => [item.date, item.start, item.end])).toEqual([
      ['2026-12-15', '23:00', '23:59'],
      ['2026-12-16', '00:00', '07:00'],
    ]);
    expect(blockDefaultEnd('meal', '12:00', '13:30')).toBe('13:00');
    expect(blockDefaultEnd('free', '12:00', '13:30')).toBe('13:30');
    expect(blockDefaultEnd('sleep', '22:00', '24:00')).toBe('06:00');
  });
  it('이른 아침 활동(06:30~10:00)은 06:30부터 넣어요', () => {
    const [morning] = freeGaps(base, '2026-12-15');
    const napaling = { providerId: 'n', name: '나팔링', stayMinutes: 120, openTime: '06:30', closeTime: '10:00' };
    expect(suggestForGap(morning!, [napaling], new Set()).map((s) => [s.start, s.end])).toEqual([['06:30', '08:30']]);
  });
});

describe('시간대 추천', () => {
  const napaling = { providerId: 'napaling', name: '나팔링', stayMinutes: 120, openTime: '06:30', closeTime: '10:00', priority: 1 as const };
  const beach = { providerId: 'beach', name: '해변', stayMinutes: 90, bestTime: '해 질 녘 17~18시' };
  const market = { providerId: 'market', name: '시장', stayMinutes: 60 };
  it('오전에만 하는 활동은 오전 빈 시간에만, 시간대가 좁은 것부터', () => {
    expect(suggestForGap({ from: '07:00', to: '12:00', slot: '오전' }, [market, napaling, beach], new Set()).map((s) => [s.candidate.name, s.start, s.end, s.limited])).toEqual([
      ['나팔링', '07:00', '09:00', true],
      ['시장', '07:00', '08:00', false],
    ]);
    expect(suggestForGap({ from: '13:00', to: '21:00', slot: '오후' }, [napaling, beach], new Set()).map((s) => s.candidate.name)).toEqual(['해변']);
  });
  it('좋은 시간 문구로 시간대를 짐작해요', () => {
    expect(windowOf({ providerId: 'x', name: 'x', stayMinutes: 60, bestTime: '저녁 18시 이후' })).toEqual({ from: '17:00', to: '21:00', startOnly: true });
    expect(windowOf({ providerId: 'x', name: 'x', stayMinutes: 60, bestTime: '점심 11~13시' })).toEqual({ from: '11:00', to: '13:00', startOnly: true });
    expect(windowOf({ providerId: 'x', name: 'x', stayMinutes: 60, openTime: '06:30', closeTime: '10:00' })).toEqual({ from: '06:30', to: '10:00', startOnly: false });
  });
});

describe('일정 이름 바꾸기', () => {
  const place = (id: string, name: string, providerId?: string) => ({ ...withFlights().places[0]!, id, name, category: '기타' as const, providerId });
  const item = (id: string, placeId: string, date: string, start: string, end: string) => ({ ...blockItems(placeId, date, start, end, STAMP)[0]!, id });

  it('장소 일정은 장소 이름을 바꿔요', () => {
    const trip = { ...base, places: [place('p1', '스킨스쿠버다이빙')], schedule: [item('s1', 'p1', '2026-12-15', '08:00', '13:00')] };
    const next = renameScheduleItem(trip, 's1', '  호핑 투어 ', STAMP);
    expect(next.places[0]!.name).toBe('호핑 투어');
    expect(next.schedule[0]!.placeId).toBe('p1');
  });

  it('기본 빠른 채우기(식사)는 이 일정만 새 이름의 빠른 채우기로 옮기고, 다른 식사는 그대로예요', () => {
    const meal = place('meal', '식사', 'block:meal');
    const trip = { ...base, places: [meal], schedule: [item('s1', 'meal', '2026-12-15', '12:00', '13:00'), item('s2', 'meal', '2026-12-16', '12:00', '13:00')] };
    const next = renameScheduleItem(trip, 's1', '로컬 해산물 점심', STAMP);
    expect(next.places.find((entry) => entry.id === 'meal')!.name).toBe('식사');
    const moved = next.places.find((entry) => entry.id === next.schedule[0]!.placeId)!;
    expect(moved.name).toBe('로컬 해산물 점심');
    expect(moved.providerId).toMatch(/^block:meal:/);
    expect(next.schedule[1]!.placeId).toBe('meal');
  });

  it('직접 적은 활동이 한 번만 쓰이면 장소 이름만, 자정을 넘긴 두 칸은 함께 바뀌어요', () => {
    const night = place('night', '야시장', 'block:free:c1');
    const trip = { ...base, places: [night], schedule: [item('a', 'night', '2026-12-15', '22:00', '23:59'), item('b', 'night', '2026-12-16', '00:00', '01:30')] };
    const next = renameScheduleItem(trip, 'a', '야시장 산책', STAMP);
    expect(next.places).toHaveLength(1);
    expect(next.places[0]!.name).toBe('야시장 산책');
    expect(next.schedule.map((entry) => entry.placeId)).toEqual(['night', 'night']);
  });

  it('빈 이름·같은 이름은 그대로예요', () => {
    const trip = { ...base, places: [place('p1', '호캉스')], schedule: [item('s1', 'p1', '2026-12-16', '00:00', '11:00')] };
    expect(renameScheduleItem(trip, 's1', '   ', STAMP)).toBe(trip);
    expect(renameScheduleItem(trip, 's1', '호캉스', STAMP)).toBe(trip);
  });
});

describe('일정 위치만 정하기 (지도에서 고른 곳)', () => {
  const place = (id: string, name: string, providerId?: string, at?: { lat: number; lng: number; address?: string }) => ({ ...withFlights().places[0]!, id, name, category: '기타' as const, providerId, lat: at?.lat, lng: at?.lng, address: at?.address, local: undefined });
  const item = (id: string, placeId: string, date: string, start: string, end: string) => ({ ...blockItems(placeId, date, start, end, STAMP)[0]!, id });
  const airport = place('src', '김해공항', 'google:abc', { lat: 35.17, lng: 128.94, address: '부산 강서구' });

  it('이 일정만 쓰는 빠른 채우기는 이름·시각은 그대로, 위치만 붙고 방금 담은 장소는 빠져요', () => {
    const board = place('board', '비행기탑승', 'block:free:c1');
    const trip = { ...base, places: [board, airport], schedule: [item('s1', 'board', '2026-12-14', '19:00', '21:00')] };
    const next = setItemLocation(trip, 's1', 'src', STAMP, true);
    const located = next.places.find((entry) => entry.id === 'board')!;
    expect(located).toMatchObject({ name: '비행기탑승', lat: 35.17, lng: 128.94, address: '부산 강서구' });
    expect(next.schedule[0]).toMatchObject({ placeId: 'board', start: '19:00', end: '21:00' });
    expect(next.places.some((entry) => entry.id === 'src')).toBe(false);
  });

  it('다른 일정과 같이 쓰는 장소는 이 일정만 같은 이름의 새 장소로 옮겨요', () => {
    const meal = place('meal', '식사', 'block:meal');
    const trip = { ...base, places: [meal, airport], schedule: [item('s1', 'meal', '2026-12-15', '12:00', '13:00'), item('s2', 'meal', '2026-12-16', '12:00', '13:00')] };
    const next = setItemLocation(trip, 's1', 'src', STAMP, false);
    const moved = next.places.find((entry) => entry.id === next.schedule[0]!.placeId)!;
    expect(moved).toMatchObject({ name: '식사', lat: 35.17 });
    expect(moved.providerId).toMatch(/^block:meal:/);
    expect(next.schedule[1]!.placeId).toBe('meal');
    expect(next.places.find((entry) => entry.id === 'meal')!.lat).toBeUndefined();
    expect(next.places.some((entry) => entry.id === 'src')).toBe(true);
  });

  it('이 일정만 쓰는 담은 장소는 그 장소에 위치를 적고 검색 공급자 연결을 끊어요(같은 이름이 둘 생기지 않게)', () => {
    const street = place('street', '산넨자카', 'sample:kyoto-1', { lat: 1, lng: 1 });
    const trip = { ...base, places: [street, airport], schedule: [item('s1', 'street', '2026-12-15', '12:00', '13:00')] };
    const next = setItemLocation(trip, 's1', 'src', STAMP, false);
    expect(next.places.filter((entry) => entry.name === '산넨자카')).toHaveLength(1);
    expect(next.places.find((entry) => entry.id === 'street')).toMatchObject({ lat: 35.17, providerId: undefined, source: 'manual' });
  });

  it('위치가 없는 장소를 고르면 바꾸지 않아요', () => {
    const board = place('board', '비행기탑승', 'block:free:c1');
    const plain = place('plain', '어딘가');
    const trip = { ...base, places: [board, plain], schedule: [item('s1', 'board', '2026-12-14', '19:00', '21:00')] };
    expect(setItemLocation(trip, 's1', 'plain', STAMP, true)).toBe(trip);
  });
});
