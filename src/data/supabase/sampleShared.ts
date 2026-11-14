/**
 * 함께 들어 있는 샘플 공유 일정 (원본 explore-data.json의 "천천히 걸어서 더 좋았던 교토" 등).
 * 클라우드가 없을 때 탐색·공유 화면이 비어 보이지 않게 써요. isSample = true → 신고 대상이 아니고 화면에 "샘플" 칩.
 */
import { type SharedItinerary, sharedItinerarySchema } from '@/domain/types';

const KYOTO = { city: '교토', country: '일본', countryCode: '392', lat: 35.0116, lng: 135.7681 };

const RAW: unknown[] = [
  {
    token: 'sample-share-kyoto',
    title: '천천히 걸어서 더 좋았던 교토',
    author: { id: 'sample-author-soyun', name: '여행하는 소윤' },
    destinations: [KYOTO],
    timezone: 'Asia/Tokyo',
    month: '2025-11',
    days: 4,
    companionStyle: '혼자',
    themes: ['산책', '문화'],
    cover: 'asset:/img/kyoto-a.webp',
    visibility: 'public',
    items: [
      { day: 1, start: '09:30', name: '기요미즈데라', category: '문화', stayMinutes: 90, lat: 34.9949, lng: 135.785 },
      { day: 1, start: '13:30', name: '산넨자카', category: '산책', stayMinutes: 60, lat: 34.9959, lng: 135.7809 },
      { day: 2, start: '09:30', name: '기온 거리', category: '산책', stayMinutes: 80, lat: 35.003, lng: 135.778 },
      { day: 2, start: '13:30', name: '니시키 시장', category: '맛집', stayMinutes: 70, lat: 35.005, lng: 135.7649 },
    ],
    copies: 0,
    isSample: true,
    createdAt: '2025-11-20T00:00:00.000Z',
  },
  {
    token: 'sample-share-kyoto-morning',
    title: '이른 아침의 교토 이틀',
    author: { id: 'sample-author-morning', name: '아침형 여행자' },
    destinations: [KYOTO],
    timezone: 'Asia/Tokyo',
    month: '2025-04',
    days: 2,
    companionStyle: '친구',
    themes: ['자연', '사진'],
    cover: 'asset:/img/kyoto-b.webp',
    visibility: 'public',
    items: [
      { day: 1, start: '07:00', name: '후시미 이나리 신사', category: '문화', stayMinutes: 120, lat: 34.9671, lng: 135.7727 },
      { day: 2, start: '07:30', name: '아라시야마 대나무 숲', category: '자연', stayMinutes: 90, lat: 35.017, lng: 135.6715 },
    ],
    copies: 0,
    isSample: true,
    createdAt: '2025-04-18T00:00:00.000Z',
  },
];

export const SAMPLE_SHARED: readonly SharedItinerary[] = RAW.map((item) => sharedItinerarySchema.parse(item));
