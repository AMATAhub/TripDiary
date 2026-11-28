/**
 * 데모·체험용 여행 데이터. 날짜는 "오늘" 기준으로 만들어서 언제 열어도 같은 모습이에요.
 * - sampleKyotoTrip: 첫 실행 체험용 샘플 (isSample = true → 통계·지도·공유에서 제외)
 * - sampleOngoingTrip · samplePastTrip: 여행 중 · 다녀온 후 다이어리 화면을 보는 샘플 (디버그 패널 "여행 중·다녀온 샘플")
 * - demoTrips(4): 시안 대조용 (다녀온 나라 3, 계획 나라 1)
 */
import { type LocalDate, addDays, addMinutes } from '@/domain/date';
import { resolveDestination } from '@/domain/countries';
import { estimateTravelMinutes } from '@/domain/geo';
import { type FlightInput, flightEntries } from '@/domain/dayPlan';
import { type Expense, type ExpenseCategory, type PackingItem, type Place, type PlaceCategory, type ScheduleItem, type Trip, tripSchema } from '@/domain/types';

const STAMP = '2026-01-01T00:00:00.000Z';

interface SeedPlace {
  name: string;
  category: PlaceCategory;
  lat: number;
  lng: number;
  stay: number;
  priority?: 1 | 2 | 3;
  image?: string;
  open?: string;
  close?: string;
}

function buildTrip(input: {
  id: string;
  name: string;
  cities: string[];
  start: LocalDate;
  days: number;
  companionStyle: string;
  themes: string[];
  companions?: string[];
  budget?: number;
  lodging?: string;
  cover?: string;
  places: SeedPlace[];
  perDay?: number;
  isSample?: boolean;
  notes?: Record<number, string>;
  visited?: boolean;
}): Trip {
  const destinations = input.cities.map((city) => {
    const resolved = resolveDestination(city);
    return { city: resolved.city, country: resolved.country, countryCode: resolved.countryCode, lat: resolved.lat, lng: resolved.lng };
  });
  const timezone = resolveDestination(input.cities[0] ?? '').timezone ?? 'Asia/Seoul';
  const source = input.isSample ? 'sample' : 'manual';
  const places: Place[] = input.places.map((place, index) => ({
    id: `${input.id}-p${index + 1}`,
    name: place.name,
    city: destinations[0]?.city ?? '',
    lat: place.lat,
    lng: place.lng,
    category: place.category,
    stayMinutes: place.stay,
    priority: place.priority ?? 2,
    openTime: place.open,
    closeTime: place.close,
    hoursVerified: false,
    image: place.image,
    note: '',
    source,
    updatedAt: STAMP,
  }));
  const perDay = input.perDay ?? 3;
  const schedule: ScheduleItem[] = [];
  places.forEach((place, index) => {
    const dayIndex = Math.floor(index / perDay);
    if (dayIndex >= input.days) return;
    const slot = index % perDay;
    const previous = slot > 0 ? schedule[schedule.length - 1] : undefined;
    const previousPlace = slot > 0 ? places[index - 1] : undefined;
    const travel = previousPlace ? (estimateTravelMinutes(previousPlace as { lat: number; lng: number }, place as { lat: number; lng: number }) ?? 0) : 0;
    const start = previous ? addMinutes(previous.end, travel) : '09:30';
    schedule.push({
      id: `${input.id}-s${index + 1}`,
      placeId: place.id,
      date: addDays(input.start, dayIndex),
      start,
      end: addMinutes(start, place.stayMinutes),
      fixed: false,
      travelMinutes: travel,
      travelSource: 'estimated',
      updatedAt: STAMP,
    });
  });
  const visits = input.visited
    ? schedule.map((item, index) => ({
        id: `${input.id}-v${index + 1}`,
        date: item.date,
        placeId: item.placeId,
        title: places.find((place) => place.id === item.placeId)?.name ?? '',
        time: addMinutes(item.start, 10),
        memo: '',
        updatedAt: STAMP,
      }))
    : [];
  return tripSchema.parse({
    id: input.id,
    name: input.name,
    destinations,
    startDate: input.start,
    endDate: addDays(input.start, input.days - 1),
    timezone,
    cover: input.cover,
    companionStyle: input.companionStyle,
    themes: input.themes,
    companions: (input.companions ?? []).map((name) => ({ name })),
    budget: input.budget,
    lodging: input.lodging ? { name: input.lodging } : undefined,
    isSample: input.isSample ?? false,
    places,
    schedule,
    visits,
    notes: Object.entries(input.notes ?? {}).map(([day, text]) => ({ date: addDays(input.start, Number(day) - 1), text, updatedAt: STAMP })),
    rev: 1,
    createdAt: STAMP,
    updatedAt: STAMP,
  });
}

const KYOTO_PLACES: SeedPlace[] = [
  { name: '기요미즈데라', category: '문화', lat: 34.9949, lng: 135.785, stay: 90, priority: 1, image: 'asset:/img/kyoto-a.webp', open: '06:00', close: '18:00' },
  { name: '산넨자카', category: '산책', lat: 34.9959, lng: 135.7809, stay: 60, image: 'asset:/img/kyoto-a.webp' },
  { name: '기온 거리', category: '산책', lat: 35.003, lng: 135.778, stay: 60, image: 'asset:/img/kyoto-a.webp' },
  { name: '니시키 시장', category: '맛집', lat: 35.005, lng: 135.7649, stay: 75, priority: 1, open: '10:00', close: '18:00' },
  { name: '후시미 이나리 신사', category: '문화', lat: 34.9671, lng: 135.7727, stay: 120, priority: 1, image: 'asset:/img/kyoto-b.webp' },
  { name: '아라시야마 대나무 숲', category: '자연', lat: 35.017, lng: 135.6715, stay: 90, image: 'asset:/img/kyoto-b.webp' },
];

/** 첫 실행 체험용 샘플 여행 (교토 3박 4일, 2주 뒤 출발) */
export function sampleKyotoTrip(today: LocalDate): Trip {
  return buildTrip({
    id: 'sample-kyoto',
    name: '교토 산책 여행',
    cities: ['교토'],
    start: addDays(today, 14),
    days: 4,
    companionStyle: '혼자',
    themes: ['산책', '문화'],
    lodging: '교토역 근처 숙소',
    cover: 'asset:/img/kyoto-a.webp',
    places: KYOTO_PLACES,
    perDay: 2,
    isSample: true,
  });
}

// ───────────── 단계별 체험 샘플 (여행 중 · 다녀온 후) ─────────────

/** 샘플 일정 한 줄: [장소 번호, 몇째 날(0부터), 시작 시각] */
type PlanRow = readonly [place: number, day: number, start: string];

/** 정해 둔 일정으로 장소·일정을 다시 짜요 (buildTrip의 자동 배치 대신) */
function withPlan(trip: Trip, rows: readonly PlanRow[]): Trip {
  const schedule: ScheduleItem[] = rows.map(([placeIndex, day, start], index) => {
    const place = trip.places[placeIndex] as Place;
    const previous = index > 0 ? rows[index - 1] : undefined;
    const previousPlace = previous && previous[1] === day ? trip.places[previous[0]] : undefined;
    const travel = previousPlace ? (estimateTravelMinutes(previousPlace as { lat: number; lng: number }, place as { lat: number; lng: number }) ?? 0) : 0;
    return { id: `${trip.id}-s${index + 1}`, placeId: place.id, date: addDays(trip.startDate, day), start, end: addMinutes(start, place.stayMinutes), fixed: false, travelMinutes: travel, travelSource: 'estimated', timeSource: 'user', updatedAt: STAMP };
  });
  return { ...trip, schedule };
}

/** 항공편을 고정 일정으로 붙여요 (여행 기간 밖으로 넘어간 도착은 빼요) */
function withFlights(trip: Trip, flights: readonly FlightInput[]): Trip {
  const entries = flights.map((flight, index) => {
    const { place, items } = flightEntries(flight, STAMP);
    const id = `${trip.id}-f${index + 1}`;
    return { place: { ...place, id }, items: items.filter((item) => item.date >= trip.startDate && item.date <= trip.endDate).map((item, itemIndex) => ({ ...item, id: `${id}-${itemIndex + 1}`, placeId: id })) };
  });
  return { ...trip, places: [...trip.places, ...entries.map((entry) => entry.place)], schedule: [...trip.schedule, ...entries.flatMap((entry) => entry.items)] };
}

/** 샘플 경비 한 줄: [제목, 금액, 통화, 분류, 날짜, 시각?, 낸 사람?] */
type ExpenseRow = readonly [title: string, amount: number, currency: string, category: ExpenseCategory, date: LocalDate, time?: string, payer?: string];

function expensesOf(tripId: string, rows: readonly ExpenseRow[]): Expense[] {
  return rows.map(([title, amount, currency, category, date, time, payer], index) => ({ id: `${tripId}-e${index + 1}`, title, amount, currency, category, date, time, payer: payer ?? '나', split: [], createdAt: STAMP, updatedAt: STAMP }));
}

function packingOf(tripId: string, rows: readonly (readonly [text: string, done: boolean])[]): PackingItem[] {
  return rows.map(([text, done], index) => ({ id: `${tripId}-k${index + 1}`, text, done }));
}

/**
 * 여행 중 체험 샘플: 다낭 3박 4일. 어제 밤 비행(21:05 출발 → 오늘 00:55 도착)으로 떠나서 오늘이 2일 차예요.
 * 오늘 일정·오늘 쓴 경비·예산이 들어 있어 다이어리 "여행 중" 화면(오늘 일정 + 여행 경비)을 바로 볼 수 있어요.
 */
export function sampleOngoingTrip(today: LocalDate): Trip {
  const start = addDays(today, -1);
  const base = buildTrip({
    id: 'sample-danang',
    name: '다낭 바다 여행',
    cities: ['다낭'],
    start,
    days: 4,
    companionStyle: '친구',
    themes: ['휴양', '미식'],
    companions: ['민지'],
    budget: 1_500_000,
    lodging: '미케 비치 호텔',
    places: [
      { name: '미케 비치', category: '자연', lat: 16.0544, lng: 108.2478, stay: 90, priority: 1 },
      { name: '한 시장', category: '맛집', lat: 16.0679, lng: 108.2242, stay: 60, open: '06:00', close: '19:00' },
      { name: '다낭 대성당', category: '문화', lat: 16.0668, lng: 108.2232, stay: 30 },
      { name: '용다리 불쇼', category: '문화', lat: 16.0612, lng: 108.2271, stay: 45, open: '20:30', close: '21:30' },
      { name: '바나힐', category: '자연', lat: 15.9977, lng: 107.988, stay: 300, priority: 1, open: '07:00', close: '22:00' },
      { name: '오행산', category: '자연', lat: 16.0034, lng: 108.2635, stay: 90, open: '07:00', close: '17:30' },
      { name: '호이안 올드타운', category: '문화', lat: 15.8801, lng: 108.338, stay: 180, priority: 1 },
    ],
    isSample: true,
    notes: { 2: '새벽에 도착해서 푹 자고 미케 비치부터 걸었어요. 바닷바람이 생각보다 선선해요.' },
  });
  const planned = withPlan(base, [
    [0, 1, '10:30'],
    [1, 1, '13:00'],
    [2, 1, '14:20'],
    [3, 1, '20:45'],
    [4, 2, '08:30'],
    [5, 3, '09:30'],
    [6, 3, '13:30'],
  ]);
  const trip = withFlights(planned, [
    { number: 'VJ879', from: '인천 (ICN)', to: '다낭 (DAD)', depDate: start, depTime: '21:05', arrDate: today, arrTime: '00:55' },
    { number: 'VJ878', from: '다낭 (DAD)', to: '인천 (ICN)', depDate: addDays(start, 3), depTime: '22:40', arrDate: addDays(start, 4), arrTime: '05:50' },
  ]);
  const beach = trip.schedule.find((item) => item.placeId === `${trip.id}-p1`);
  return tripSchema.parse({
    ...trip,
    visits: beach ? [{ id: `${trip.id}-v1`, date: beach.date, placeId: beach.placeId, title: '미케 비치', time: '10:40', memo: '', updatedAt: STAMP }] : [],
    expenseRates: { VND: 0.055 },
    expenses: expensesOf(trip.id, [
      ['항공권 2명', 780_000, 'KRW', '여행 준비', addDays(start, -30)],
      ['호텔 3박', 420_000, 'KRW', '숙박', addDays(start, -20), undefined, '민지'],
      ['공항 그랩', 180_000, 'VND', '교통', today, '01:30'],
      ['쌀국수 아침', 140_000, 'VND', '식사', today, '10:00'],
      ['한 시장 라탄백', 350_000, 'VND', '기념품', today, '13:40', '민지'],
      ['코코넛 커피', 90_000, 'VND', '카페·간식', today, '15:10'],
    ]),
    packing: packingOf(trip.id, [
      ['여권', true],
      ['충전기·보조배터리', true],
      ['수영복', true],
      ['선크림', true],
      ['우산', false],
    ]),
  });
}

/**
 * 다녀온 후 체험 샘플: 타이베이 3박 4일(3주 전). 방문 기록·감상·경비(TWD 환율 포함)가 들어 있어
 * 다이어리 "다녀온 후" 화면(하루 기록 + 경비 결산·분류별 비율)을 바로 볼 수 있어요.
 */
export function samplePastTrip(today: LocalDate): Trip {
  const start = addDays(today, -21);
  const base = buildTrip({
    id: 'sample-taipei',
    name: '타이베이 미식 여행',
    cities: ['타이베이'],
    start,
    days: 4,
    companionStyle: '친구',
    themes: ['미식', '문화'],
    companions: ['지호', '서연'],
    budget: 1_800_000,
    lodging: '시먼딩 숙소',
    places: [
      { name: '융캉제', category: '맛집', lat: 25.033, lng: 121.5297, stay: 90 },
      { name: '타이베이 101', category: '문화', lat: 25.034, lng: 121.5645, stay: 90 },
      { name: '스린 야시장', category: '맛집', lat: 25.088, lng: 121.5241, stay: 120, open: '16:00', close: '23:59' },
      { name: '국립고궁박물원', category: '문화', lat: 25.1024, lng: 121.5485, stay: 150, priority: 1, open: '09:00', close: '17:00' },
      { name: '베이터우 온천', category: '자연', lat: 25.1368, lng: 121.5065, stay: 120 },
      { name: '지우펀', category: '산책', lat: 25.1092, lng: 121.8452, stay: 180, priority: 1 },
    ],
    isSample: true,
    visited: true,
    notes: {
      1: '도착하자마자 융캉제에서 우육면. 101 전망대 노을이 정말 예뻤어요.',
      3: '지우펀 골목은 비가 조금 와서 더 운치 있었어요. 홍등이 켜질 때까지 기다린 보람이 있었어요.',
    },
  });
  const planned = withPlan(base, [
    [0, 0, '12:30'],
    [1, 0, '15:30'],
    [2, 0, '18:30'],
    [3, 1, '09:30'],
    [4, 1, '14:30'],
    [5, 2, '10:00'],
  ]);
  const visitedTrip = { ...planned, visits: planned.schedule.map((item, index) => ({ id: `${planned.id}-v${index + 1}`, date: item.date, placeId: item.placeId, title: planned.places.find((place) => place.id === item.placeId)?.name ?? '', time: addMinutes(item.start, 10), memo: '', updatedAt: STAMP })) };
  const trip = withFlights(visitedTrip, [
    { number: 'BR169', from: '인천 (ICN)', to: '타오위안 (TPE)', depDate: start, depTime: '08:00', arrDate: start, arrTime: '09:40' },
    { number: 'BR160', from: '타오위안 (TPE)', to: '인천 (ICN)', depDate: addDays(start, 3), depTime: '19:40', arrDate: addDays(start, 3), arrTime: '23:10' },
  ]);
  return tripSchema.parse({
    ...trip,
    expenseRates: { TWD: 43 },
    expenses: expensesOf(trip.id, [
      ['항공권 3명', 1_140_000, 'KRW', '여행 준비', addDays(start, -40)],
      ['호텔 3박', 510_000, 'KRW', '숙박', addDays(start, -25), undefined, '지호'],
      ['딘타이펑', 2_100, 'TWD', '식사', start, '12:40', '서연'],
      ['스린 야시장', 900, 'TWD', '식사', start, '19:00', '지호'],
      ['고궁 입장권', 1_050, 'TWD', '관광', addDays(start, 1), '09:30', '서연'],
      ['버블티', 360, 'TWD', '카페·간식', addDays(start, 1), '15:00'],
      ['지우펀 택시', 1_500, 'TWD', '교통', addDays(start, 2), '09:10'],
      ['펑리수', 1_800, 'TWD', '기념품', addDays(start, 3), '11:00'],
    ]),
    packing: packingOf(trip.id, [
      ['여권', true],
      ['충전기·보조배터리', true],
      ['이지카드', true],
      ['우산', true],
    ]),
  });
}

/** 시안 대조·데모용 실제 형태의 여행 묶음 */
export function demoTrips(today: LocalDate, count: 1 | 4 | 50 = 4): Trip[] {
  const paris = buildTrip({
    id: 'demo-paris',
    name: '파리 가을 산책',
    cities: ['파리'],
    start: addDays(today, 12),
    days: 4,
    companionStyle: '커플',
    themes: ['문화', '미식'],
    companions: ['지우', '민서'],
    budget: 864000,
    lodging: '마레 지구 숙소',
    places: [
      { name: '몽마르트르', category: '산책', lat: 48.8867, lng: 2.3431, stay: 90, priority: 1 },
      { name: '루브르 박물관', category: '문화', lat: 48.8606, lng: 2.3376, stay: 150, priority: 1, open: '09:00', close: '18:00' },
      { name: '마레 지구 쇼핑', category: '쇼핑', lat: 48.8579, lng: 2.3622, stay: 90, priority: 1 },
      { name: '오르세 미술관', category: '문화', lat: 48.86, lng: 2.3266, stay: 120 },
      { name: '생마르탱 운하', category: '산책', lat: 48.8722, lng: 2.3653, stay: 60 },
      { name: '에펠탑', category: '문화', lat: 48.8584, lng: 2.2945, stay: 90 },
    ],
    perDay: 3,
  });
  if (count === 1) return [paris];

  const base: Trip[] = [
    paris,
    buildTrip({
      id: 'demo-nice',
      name: '남프랑스 바다',
      cities: ['니스'],
      start: addDays(today, 96),
      days: 5,
      companionStyle: '친구',
      themes: ['휴양', '사진'],
      places: [
        { name: '영국인 산책로', category: '산책', lat: 43.695, lng: 7.265, stay: 60 },
        { name: '니스 구시가지', category: '맛집', lat: 43.6975, lng: 7.2757, stay: 90 },
        { name: '에즈 마을', category: '자연', lat: 43.7277, lng: 7.3617, stay: 120 },
      ],
    }),
    buildTrip({
      id: 'demo-kyoto',
      name: '교토 단풍 여행',
      cities: ['교토'],
      start: addDays(today, -24),
      days: 4,
      companionStyle: '혼자',
      themes: ['문화', '사진'],
      cover: 'asset:/img/kyoto-b.webp',
      places: KYOTO_PLACES,
      perDay: 2,
      visited: true,
      notes: { 1: '기요미즈데라에서 내려다본 단풍이 오래 기억에 남을 것 같아요.' },
    }),
    buildTrip({
      id: 'demo-rome',
      name: '로마와 밀라노',
      cities: ['로마', '밀라노'],
      start: addDays(today, -190),
      days: 8,
      companionStyle: '가족',
      themes: ['문화', '미식'],
      places: [
        { name: '콜로세움', category: '문화', lat: 41.8902, lng: 12.4922, stay: 120, priority: 1 },
        { name: '트레비 분수', category: '산책', lat: 41.9009, lng: 12.4833, stay: 45 },
        { name: '바티칸 박물관', category: '문화', lat: 41.9065, lng: 12.4536, stay: 180 },
        { name: '트라스테베레 골목', category: '맛집', lat: 41.8897, lng: 12.4689, stay: 90 },
      ],
      visited: true,
    }),
    buildTrip({
      id: 'demo-barcelona',
      name: '바르셀로나 건축 기행',
      cities: ['바르셀로나'],
      start: addDays(today, -410),
      days: 6,
      companionStyle: '친구',
      themes: ['문화', '휴양'],
      places: [
        { name: '사그라다 파밀리아', category: '문화', lat: 41.4036, lng: 2.1744, stay: 120, priority: 1 },
        { name: '구엘 공원', category: '자연', lat: 41.4145, lng: 2.1527, stay: 90 },
        { name: '보케리아 시장', category: '맛집', lat: 41.3817, lng: 2.1716, stay: 60 },
      ],
      visited: true,
    }),
  ];
  if (count === 4) return base;

  // 성능 확인용 50개: 일정 100개씩
  const cities = ['도쿄', '오사카', '방콕', '다낭', '타이베이', '런던', '프라하', '빈', '리스본', '시드니'];
  const many: Trip[] = [...base];
  for (let index = 0; many.length < 50; index += 1) {
    const city = cities[index % cities.length] ?? '도쿄';
    const center = resolveDestination(city);
    const places: SeedPlace[] = Array.from({ length: 100 }, (_, placeIndex) => ({
      name: `${city} 장소 ${placeIndex + 1}`,
      category: (['문화', '자연', '맛집', '카페', '쇼핑', '산책'] as const)[placeIndex % 6] ?? '기타',
      lat: (center.lat ?? 0) + ((placeIndex % 10) - 5) * 0.004,
      lng: (center.lng ?? 0) + (Math.floor(placeIndex / 10) - 5) * 0.004,
      stay: 45,
    }));
    many.push(
      buildTrip({
        id: `demo-many-${index}`,
        name: `${city} 여행 ${index + 1}`,
        cities: [city],
        start: addDays(today, -40 - index * 21),
        days: 14,
        companionStyle: '혼자',
        themes: ['문화'],
        places,
        perDay: 8,
        visited: true,
      }),
    );
  }
  return many;
}
