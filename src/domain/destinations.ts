/**
 * 탐색 화면과 홈 빈 상태에 쓰는 시기별 여행지 사전 (자체 작성 샘플 정보).
 * 화면에는 항상 "샘플 정보"라고 표시해요. 실제 제공자는 PlaceProvider로 붙여요.
 */
import { CITIES, type CityEntry, countryByCode } from './countries';

export interface DestinationGuide {
  id: string;
  city: string;
  country: string;
  countryCode: string;
  timezone: string;
  lat: number;
  lng: number;
  /** 가기 좋은 달 (1~12) */
  bestMonths: number[];
  summary: string;
  tags: string[];
  /** 추천 일수 */
  days: number;
  image?: string;
}

const GUIDES: { city: string; bestMonths: number[]; summary: string; tags: string[]; days: number; image?: string }[] = [
  { city: '교토', bestMonths: [3, 4, 10, 11], summary: '단풍과 벚꽃 철에 골목 산책이 좋아요', tags: ['산책', '문화', '사찰'], days: 4, image: 'asset:/img/kyoto-a.webp' },
  { city: '도쿄', bestMonths: [3, 4, 5, 10, 11], summary: '동네마다 분위기가 달라 며칠을 나눠 보기 좋아요', tags: ['미식', '쇼핑', '전시'], days: 4 },
  { city: '오사카', bestMonths: [4, 5, 10, 11], summary: '먹거리 골목을 걸으며 하루를 채우기 좋아요', tags: ['미식', '쇼핑'], days: 3 },
  { city: '삿포로', bestMonths: [1, 2, 7, 8], summary: '한겨울 눈과 한여름 서늘한 날씨가 매력이에요', tags: ['자연', '미식'], days: 4 },
  { city: '제주', bestMonths: [4, 5, 6, 9, 10], summary: '오름과 바다를 하루에 함께 볼 수 있어요', tags: ['자연', '휴양'], days: 3 },
  { city: '타이베이', bestMonths: [3, 4, 10, 11, 12], summary: '야시장과 근교 산책을 묶기 좋아요', tags: ['미식', '산책'], days: 4 },
  { city: '다낭', bestMonths: [2, 3, 4, 5], summary: '건기에 바다와 구시가지를 함께 다녀요', tags: ['휴양', '미식'], days: 4 },
  { city: '방콕', bestMonths: [11, 12, 1, 2], summary: '선선한 건기에 사원과 시장을 둘러봐요', tags: ['문화', '미식'], days: 4 },
  { city: '발리', bestMonths: [5, 6, 7, 8, 9], summary: '건기에 해변과 논 풍경이 가장 좋아요', tags: ['휴양', '자연'], days: 6 },
  { city: '파리', bestMonths: [4, 5, 6, 9, 10], summary: '미술관과 골목 카페를 번갈아 걷기 좋아요', tags: ['문화', '미식', '산책'], days: 5 },
  { city: '로마', bestMonths: [4, 5, 9, 10], summary: '유적 사이를 걷기 좋은 봄·가을이 좋아요', tags: ['문화', '미식'], days: 4 },
  { city: '바르셀로나', bestMonths: [5, 6, 9, 10], summary: '건축과 바다를 하루에 함께 볼 수 있어요', tags: ['문화', '휴양'], days: 5 },
  { city: '리스본', bestMonths: [4, 5, 6, 9, 10], summary: '언덕 전망대와 트램 골목이 매력이에요', tags: ['산책', '미식'], days: 4 },
  { city: '프라하', bestMonths: [5, 6, 9, 12], summary: '구시가지를 걸어서 대부분 볼 수 있어요', tags: ['문화', '산책'], days: 3 },
  { city: '인터라켄', bestMonths: [6, 7, 8, 9], summary: '여름에 산악 열차와 트레킹이 좋아요', tags: ['자연'], days: 4 },
  { city: '뉴욕', bestMonths: [5, 6, 9, 10, 12], summary: '공원과 미술관, 공연을 나눠 담기 좋아요', tags: ['문화', '쇼핑'], days: 6 },
  { city: '시드니', bestMonths: [10, 11, 12, 1, 2, 3], summary: '우리 겨울에 떠나는 여름 바다예요', tags: ['자연', '휴양'], days: 6 },
  { city: '레이캬비크', bestMonths: [2, 3, 9, 10], summary: '오로라를 기다리기 좋은 시기예요', tags: ['자연'], days: 5 },
];

export const DESTINATION_GUIDES: readonly DestinationGuide[] = GUIDES.flatMap((guide) => {
  const entry: CityEntry | undefined = CITIES.find((city) => city.ko === guide.city);
  if (!entry) return [];
  return [
    {
      id: entry.en.toLowerCase().replace(/\s+/g, '-'),
      ...guide,
      city: entry.ko,
      country: countryByCode(entry.countryCode)?.ko ?? '',
      countryCode: entry.countryCode,
      timezone: entry.timezone,
      lat: entry.lat,
      lng: entry.lng,
    },
  ];
});

export function guidesForMonth(month: number): DestinationGuide[] {
  return DESTINATION_GUIDES.filter((guide) => guide.bestMonths.includes(month));
}

/** 이번 달에 추천할 한 곳 (날짜에 따라 바뀌지만 같은 날에는 항상 같아요) */
export function pickGuide(month: number, dayOfMonth: number): DestinationGuide | undefined {
  const list = guidesForMonth(month);
  const pool = list.length > 0 ? list : DESTINATION_GUIDES;
  return pool[dayOfMonth % pool.length];
}
