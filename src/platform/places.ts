/**
 * 장소 검색 어댑터.
 * 화면은 `getPlaceProvider()`만 써요. 실제 장소 서비스(예: Google Places, Kakao)를 붙일 때는
 * `PlaceProvider`를 구현해서 `setPlaceProvider()`로 바꾸면 돼요. 화면 코드는 바꾸지 않아요.
 *
 * 기본 구현은 원본 앱의 교토 샘플 카탈로그(docs/reference/legacy/sample-data.json)예요.
 * 결과는 전부 `source: 'sample'`이고 영업시간은 "확인 안 됨"이에요.
 */
import { isFramePlace } from '@/domain/dayPlan';
import { type LatLng, haversineKm } from '@/domain/geo';
import { type Place, type PlaceCategory, PLACE_CATEGORIES, newId } from '@/domain/types';
import { CITY_SAMPLE_CATALOG } from './citySamples';

export type PlaceSource = Place['source'];

export interface PlaceCandidate {
  /** 제공자 안에서의 id (같은 장소를 두 번 담지 않도록 비교해요) */
  providerId: string;
  name: string;
  city: string;
  country?: string;
  lat?: number;
  lng?: number;
  category: PlaceCategory;
  stayMinutes: number;
  priority?: 1 | 2 | 3;
  openTime?: string;
  closeTime?: string;
  address?: string;
  url?: string;
  image?: string;
  note?: string;
  /** 한 줄 소개 (샘플) */
  summary?: string;
  /** 가기 좋은 시기 (샘플) */
  bestSeason?: string;
  /** 가기 좋은 시간대 (샘플) */
  bestTime?: string;
  /** 하면 좋은 활동 (샘플) */
  activities?: readonly string[];
  source: PlaceSource;
  /** near를 줬을 때 그 지점에서의 직선거리(km) */
  distanceKm?: number;
}

export interface PlaceSearchOptions {
  near?: LatLng;
  category?: PlaceCategory;
  limit?: number;
  signal?: AbortSignal;
}

export interface RouteEstimate {
  minutes: number;
  source: 'provider';
}

export interface PlaceProvider {
  id: string;
  /** 화면에 보일 이름 ("교토 샘플") */
  label: string;
  /** 결과가 샘플(체험용)인지 */
  sample: boolean;
  search(query: string, options?: PlaceSearchOptions): Promise<PlaceCandidate[]>;
  /** 실제 경로 시간. 지원하지 않으면 없어도 돼요 (그때는 직선거리 추정을 써요). */
  route?(from: LatLng, to: LatLng, options?: { signal?: AbortSignal }): Promise<RouteEstimate | null>;
}

// ───────────────────────── 샘플 카탈로그 ─────────────────────────

/** sample-data.json의 places를 새 스키마로 옮긴 것. 우선순위는 원본 3(필수)→1, 2→2, 1(보통)→3. */
export const SAMPLE_CATALOG: readonly PlaceCandidate[] = [
  { providerId: 'kyoto-kiyomizu', name: '기요미즈데라', city: '교토', country: '일본', lat: 34.9949, lng: 135.785, category: '문화', stayMinutes: 90, priority: 1, openTime: '09:00', closeTime: '17:00', address: '교토시 히가시야마구', url: 'https://www.kiyomizudera.or.jp/', image: 'asset:/img/kyoto-a.webp', source: 'sample' },
  { providerId: 'kyoto-sannenzaka', name: '산넨자카', city: '교토', country: '일본', lat: 34.9959, lng: 135.7809, category: '산책', stayMinutes: 60, priority: 2, openTime: '09:00', closeTime: '17:00', address: '교토시 히가시야마구', image: 'asset:/img/kyoto-a.webp', source: 'sample' },
  { providerId: 'kyoto-gion', name: '기온 거리', city: '교토', country: '일본', lat: 35.003, lng: 135.778, category: '산책', stayMinutes: 80, priority: 2, openTime: '09:00', closeTime: '17:00', address: '교토시 기온마치', image: 'asset:/img/kyoto-b.webp', source: 'sample' },
  { providerId: 'kyoto-nishiki', name: '니시키 시장', city: '교토', country: '일본', lat: 35.005, lng: 135.7649, category: '맛집', stayMinutes: 70, priority: 3, openTime: '09:00', closeTime: '17:00', address: '교토시 나카교구', image: 'asset:/img/kyoto-b.webp', source: 'sample' },
  { providerId: 'kyoto-fushimi', name: '후시미 이나리 신사', city: '교토', country: '일본', lat: 34.9671, lng: 135.7727, category: '문화', stayMinutes: 120, priority: 2, openTime: '09:00', closeTime: '17:00', address: '교토시 후시미구', url: 'https://inari.jp/', image: 'asset:/img/kyoto-b.webp', source: 'sample' },
  { providerId: 'kyoto-arashiyama', name: '아라시야마 대나무숲', city: '교토', country: '일본', lat: 35.017, lng: 135.6715, category: '자연', stayMinutes: 100, priority: 2, openTime: '09:00', closeTime: '17:00', address: '교토시 우쿄구', image: 'asset:/img/kyoto-a.webp', source: 'sample' },
];

export function normalizeQuery(value: string): string {
  return value.normalize('NFKC').toLocaleLowerCase('ko-KR').replace(/\s+/g, ' ').trim();
}

function matches(candidate: PlaceCandidate, query: string): boolean {
  if (!query) return true;
  const haystack = normalizeQuery([candidate.name, candidate.city, candidate.country ?? '', candidate.category, candidate.address ?? ''].join(' '));
  return query.split(' ').every((word) => haystack.includes(word));
}

function abortError(): Error {
  const error = new Error('검색을 취소했어요');
  error.name = 'AbortError';
  return error;
}

export function createCatalogProvider(catalog: readonly PlaceCandidate[], meta: { id: string; label: string; sample: boolean }): PlaceProvider {
  return {
    ...meta,
    async search(query, options = {}) {
      if (options.signal?.aborted) throw abortError();
      const normalized = normalizeQuery(query);
      const near = options.near;
      const results = catalog
        .filter((candidate) => matches(candidate, normalized))
        .filter((candidate) => !options.category || candidate.category === options.category)
        .map((candidate) => ({
          ...candidate,
          distanceKm: near && candidate.lat !== undefined && candidate.lng !== undefined ? haversineKm(near, { lat: candidate.lat, lng: candidate.lng }) : undefined,
        }));
      if (near) results.sort((a, b) => (a.distanceKm ?? Infinity) - (b.distanceKm ?? Infinity));
      return results.slice(0, options.limit ?? 30);
    },
  };
}

export const samplePlaceProvider: PlaceProvider = createCatalogProvider(SAMPLE_CATALOG, { id: 'sample', label: '교토 샘플', sample: true });

/** 교토 + 도시별 샘플(citySamples.ts). 화면은 가까운 결과의 도시 이름으로 "보홀 샘플"처럼 보여 줘요. */
export const allSamplesProvider: PlaceProvider = createCatalogProvider([...SAMPLE_CATALOG, ...CITY_SAMPLE_CATALOG], { id: 'sample', label: '샘플', sample: true });

let currentProvider: PlaceProvider = allSamplesProvider;

export function getPlaceProvider(): PlaceProvider {
  return currentProvider;
}

/** 실제 장소 서비스를 붙일 때 앱 시작 시 한 번 불러요. */
export function setPlaceProvider(provider: PlaceProvider): void {
  currentProvider = provider;
}

// ───────────────────────── 직접 입력 ─────────────────────────

export interface ManualPlaceInput {
  name: string;
  city: string;
  category?: PlaceCategory;
  lat?: number;
  lng?: number;
  stayMinutes?: number;
  note?: string;
  address?: string;
}

/** "직접 입력" 후보. 좌표가 없어도 담을 수 있어요(지도에는 안 보이고 이동 시간은 기본 추정값을 써요). */
export function manualCandidate(input: ManualPlaceInput): PlaceCandidate {
  return {
    providerId: `manual:${normalizeQuery(input.name)}`,
    name: input.name.trim(),
    city: input.city,
    lat: input.lat,
    lng: input.lng,
    category: input.category && PLACE_CATEGORIES.includes(input.category) ? input.category : '기타',
    stayMinutes: input.stayMinutes ?? 60,
    note: input.note,
    address: input.address?.trim() || undefined,
    source: 'manual',
  };
}

const clampStay = (minutes: number) => Math.min(720, Math.max(10, Math.round(minutes / 5) * 5));

/** 샘플의 소개·시기·시간대·활동을 담은 장소 메모로 옮겨요(장소 모양은 바꾸지 않아요). */
function candidateNote(candidate: PlaceCandidate): string {
  const lines = [
    candidate.summary,
    candidate.bestSeason ? `좋은 시기: ${candidate.bestSeason}` : '',
    candidate.bestTime ? `좋은 시간: ${candidate.bestTime}` : '',
    candidate.activities && candidate.activities.length > 0 ? `할 거리: ${candidate.activities.join(' · ')}` : '',
    candidate.note,
  ].filter(Boolean);
  return lines.join('\n');
}

/** 후보 → 여행에 담을 Place. 영업시간은 항상 "확인 안 됨"으로 시작해요. */
export function candidateToPlace(candidate: PlaceCandidate, stamp: string, id: string = newId('pl')): Place {
  return {
    id,
    name: candidate.name.slice(0, 80),
    city: candidate.city.slice(0, 40),
    lat: candidate.lat,
    lng: candidate.lng,
    category: candidate.category,
    stayMinutes: clampStay(candidate.stayMinutes),
    priority: candidate.priority ?? 2,
    openTime: candidate.openTime,
    closeTime: candidate.closeTime,
    hoursVerified: false,
    image: candidate.image,
    note: candidateNote(candidate).slice(0, 1000),
    address: candidate.address ? candidate.address.slice(0, 200) : undefined,
    url: candidate.url && /^https?:\/\//.test(candidate.url) ? candidate.url : undefined,
    // 직접 입력(`manual:이름`)은 공급자 id가 아니라서 저장하지 않아요: 같은 이름의 목록 장소와 이름으로 비교돼요
    providerId: candidate.providerId.startsWith('manual:') ? undefined : candidate.providerId.slice(0, 120),
    source: candidate.source,
    updatedAt: stamp,
  };
}

/** 같은 장소로 볼 최대 거리(km) */
const SAME_PLACE_KM = 0.15;

/** 띄어쓰기·문장부호를 없앤 비교용 이름 ("대나무 숲" = "대나무숲") */
export function placeNameKey(value: string): string {
  return normalizeQuery(value).replace(/[\s\p{P}\p{S}]/gu, '');
}

/**
 * 이미 담은 장소인지.
 * 0) 일정 뼈대용 장소(항공편, 빠른 채우기, "이 일정 추가하기"로 직접 적은 일정)는 "담은 장소" 목록에 없어서 비교하지 않아요.
 *    이름이 같은 일정이 있어도(그 일정을 지운 뒤 장소만 남아 있어도) 지도에서 찾은 장소를 담을 수 있어야 해요.
 * 1) 둘 다 공급자 id가 있으면 id가 같을 때만 같은 장소(다르면 이름이 같아도 다른 장소)
 * 2) 없으면 띄어쓰기·문장부호를 뺀 이름이 같고, 둘 다 좌표가 있으면 150m 안일 때 같은 장소.
 *    좌표가 한쪽이라도 없으면 이름만 봐요. 이름만 같고 먼 곳은 합치지 않아요.
 */
export function isSaved(candidate: PlaceCandidate, places: readonly Place[]): Place | undefined {
  const key = placeNameKey(candidate.name);
  return places.find((place) => {
    if (isFramePlace(place)) return false;
    const savedId = place.providerId;
    if (savedId && candidate.providerId && !candidate.providerId.startsWith('manual:')) return savedId === candidate.providerId;
    if (placeNameKey(place.name) !== key) return false;
    if (candidate.lat === undefined || candidate.lng === undefined || place.lat === undefined || place.lng === undefined) return true;
    return haversineKm({ lat: candidate.lat, lng: candidate.lng }, { lat: place.lat, lng: place.lng }) <= SAME_PLACE_KM;
  });
}
