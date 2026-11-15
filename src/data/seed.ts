/**
 * 데모·체험용 여행 데이터. 날짜는 "오늘" 기준으로 만들어서 언제 열어도 같은 모습이에요.
 * - sampleKyotoTrip: 첫 실행 체험용 샘플 (isSample = true → 통계·지도·공유에서 제외)
 * - demoTrips(4): 시안 대조용 (다녀온 나라 3, 계획 나라 1)
 */
import { type LocalDate, addDays, addMinutes } from '@/domain/date';
import { resolveDestination } from '@/domain/countries';
import { estimateTravelMinutes } from '@/domain/geo';
import { type Place, type PlaceCategory, type ScheduleItem, type Trip, tripSchema } from '@/domain/types';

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
