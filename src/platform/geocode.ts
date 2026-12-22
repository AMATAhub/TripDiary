/**
 * 지도 검색(이름·주소 → 좌표) 어댑터.
 * 화면은 `getGeocoder()`만 써요. 구글 Places 등으로 바꿀 때는 `Geocoder`를 구현해서 `setGeocoder()`로 끼우면 돼요.
 *
 * 구글 지도 키(`VITE_GOOGLE_MAPS_API_KEY`)가 있으면 구글 Places(한글 이름 검색, 영업시간·업종)를 써요.
 * 없으면 OpenStreetMap Nominatim(무료, 키 없음)이에요. Nominatim은 이용 규칙에 맞춰
 * - 버튼을 눌렀을 때만 찾고(입력할 때마다 찾는 자동완성 금지),
 * - 1초에 한 번 넘게 부르지 않아요.
 * 이름은 OSM에 등록된 대로라서 외국 장소는 한글보다 영어·현지어 이름으로 잘 찾아져요.
 * 배포(vercel.json) CSP의 connect-src에 https://nominatim.openstreetmap.org가 있어야 해요.
 */
import type { LatLng } from '@/domain/geo';
import { googleLibrary, hasGoogleMaps } from './googleMaps';

export interface GeocodeResult {
  id: string;
  name: string;
  /** 사람이 읽는 전체 주소 */
  address: string;
  lat: number;
  lng: number;
  /** 원본 분류 (예: tourism/hotel) */
  kind?: string;
}

/** 고른 장소 한 곳의 자세한 정보 (구글에서만 나와요) */
export interface PlaceInfo {
  /** 요일별 영업시간 (예: "월요일: 오전 9:00~오후 5:00") */
  hours?: string[];
  /** 지금 영업 중인지 (모르면 없음) */
  openNow?: boolean;
  /** 업종 (예: "한식당", "카페") */
  typeLabel?: string;
  /** 가격대 1~4 */
  priceLevel?: number;
  /** 한 줄 소개 */
  summary?: string;
  /** 무엇을 파는지 (예: 아침 식사, 커피, 디저트) */
  serves?: string[];
  /** 구글 지도에서 이 장소 보기 */
  mapsUrl?: string;
}

export interface Geocoder {
  id: string;
  label: string;
  search(query: string, options?: { near?: LatLng; signal?: AbortSignal }): Promise<GeocodeResult[]>;
  /** 고른 장소의 영업시간·업종 등. 지원하지 않으면 없어요. */
  details?(result: GeocodeResult, options?: { signal?: AbortSignal }): Promise<PlaceInfo | null>;
}

const NOMINATIM = 'https://nominatim.openstreetmap.org/search';
/** 여행지 둘레 이 정도(도) 안을 먼저 찾아요(밖도 나오긴 해요) */
const NEAR_BOX_DEG = 0.6;
const MIN_INTERVAL_MS = 1100;
let lastCall = 0;

async function waitTurn(signal?: AbortSignal): Promise<void> {
  const wait = lastCall + MIN_INTERVAL_MS - Date.now();
  lastCall = Math.max(Date.now(), lastCall + MIN_INTERVAL_MS);
  if (wait <= 0) return;
  await new Promise<void>((resolve, reject) => {
    const timer = window.setTimeout(resolve, wait);
    signal?.addEventListener('abort', () => {
      window.clearTimeout(timer);
      reject(Object.assign(new Error('검색을 취소했어요'), { name: 'AbortError' }));
    });
  });
}

interface NominatimRow {
  place_id?: number;
  name?: string;
  display_name?: string;
  lat?: string;
  lon?: string;
  category?: string;
  type?: string;
}

export const nominatimGeocoder: Geocoder = {
  id: 'osm',
  label: 'OpenStreetMap',
  async search(query, options = {}) {
    const text = query.trim();
    if (!text) return [];
    await waitTurn(options.signal);
    // 이름·주소는 항상 영어로 받아요(숙소 주소를 현지 예약·택시에 그대로 쓰기 좋게, 한글·현지어가 섞이지 않게)
    const params = new URLSearchParams({ format: 'jsonv2', limit: '5', 'accept-language': 'en', q: text });
    const near = options.near;
    if (near) params.set('viewbox', [near.lng - NEAR_BOX_DEG, near.lat + NEAR_BOX_DEG, near.lng + NEAR_BOX_DEG, near.lat - NEAR_BOX_DEG].join(','));
    const response = await fetch(`${NOMINATIM}?${params.toString()}`, { signal: options.signal, headers: { Accept: 'application/json' } });
    if (!response.ok) throw new Error(`지도 검색 실패 (${response.status})`);
    const rows = (await response.json()) as unknown;
    if (!Array.isArray(rows)) return [];
    return (rows as NominatimRow[])
      .map((row) => ({
        id: `osm:${row.place_id ?? `${row.lat},${row.lon}`}`,
        name: (row.name || row.display_name?.split(',')[0] || text).trim(),
        address: (row.display_name ?? '').trim(),
        lat: Number(row.lat),
        lng: Number(row.lon),
        kind: row.category && row.type ? `${row.category}/${row.type}` : undefined,
      }))
      .filter((row) => Number.isFinite(row.lat) && Number.isFinite(row.lng));
  },
};

// ───────────────────────── 구글 Places (키가 있을 때) ─────────────────────────

const SEARCH_RADIUS_M = 50_000;
const SERVES: [keyof google.maps.places.Place, string][] = [
  ['servesBreakfast', '아침 식사'],
  ['servesBrunch', '브런치'],
  ['servesLunch', '점심'],
  ['servesDinner', '저녁'],
  ['servesCoffee', '커피'],
  ['servesDessert', '디저트'],
  ['servesVegetarianFood', '채식 메뉴'],
  ['servesBeer', '맥주'],
  ['servesWine', '와인'],
  ['servesCocktails', '칵테일'],
];
const PRICE_LEVEL: Record<string, number> = { INEXPENSIVE: 1, MODERATE: 2, EXPENSIVE: 3, VERY_EXPENSIVE: 4 };

const WEEK_MIN = 7 * 24 * 60;

/** 정기 영업시간(periods)과 현지 UTC 차이로 지금 영업 중인지 계산해요. 정보가 모자라면 undefined. (Place.isOpen()은 베타 전용이라 직접 계산) */
export function isOpenAt(hours: google.maps.places.OpeningHours | null | undefined, utcOffsetMinutes: number | null | undefined, now: Date): boolean | undefined {
  if (!hours || !hours.periods || hours.periods.length === 0 || typeof utcOffsetMinutes !== 'number') return undefined;
  const local = new Date(now.getTime() + utcOffsetMinutes * 60_000);
  const nowMin = local.getUTCDay() * 1440 + local.getUTCHours() * 60 + local.getUTCMinutes();
  for (const period of hours.periods) {
    if (!period.close) return true; // 닫는 시각이 없으면 24시간 영업
    const start = period.open.day * 1440 + period.open.hour * 60 + period.open.minute;
    let end = period.close.day * 1440 + period.close.hour * 60 + period.close.minute;
    if (end <= start) end += WEEK_MIN; // 토→일처럼 주를 넘어가는 영업
    if ((nowMin >= start && nowMin < end) || (nowMin + WEEK_MIN >= start && nowMin + WEEK_MIN < end)) return true;
  }
  return false;
}

export const googlePlacesGeocoder: Geocoder = {
  id: 'google',
  label: 'Google',
  async search(query, options = {}) {
    const text = query.trim();
    if (!text) return [];
    const { Place } = await googleLibrary('places');
    if (options.signal?.aborted) throw Object.assign(new Error('검색을 취소했어요'), { name: 'AbortError' });
    // 검색은 이름·주소·위치만 받아요(요금이 싼 항목). 주소는 영어로 받아요.
    const { places } = await Place.searchByText({
      textQuery: text,
      fields: ['id', 'displayName', 'formattedAddress', 'location', 'primaryType'],
      language: 'en',
      maxResultCount: 5,
      ...(options.near ? { locationBias: { center: options.near, radius: SEARCH_RADIUS_M } } : {}),
    });
    return places
      .filter((place) => place.location)
      .map((place) => ({
        id: `google:${place.id}`,
        name: place.displayName ?? text,
        address: place.formattedAddress ?? '',
        lat: place.location!.lat(),
        lng: place.location!.lng(),
        kind: place.primaryType ?? undefined,
      }));
  },
  async details(result) {
    if (!result.id.startsWith('google:')) return null;
    const { Place } = await googleLibrary('places');
    // 고른 한 곳만 자세히(영업시간·업종·가격대·소개·메뉴 종류). 화면에 보일 말은 한국어로 받아요.
    const place = new Place({ id: result.id.slice('google:'.length), requestedLanguage: 'ko' });
    await place.fetchFields({
      // utcOffsetMinutes·businessStatus는 isOpen()(지금 영업 중인지)에 필요해요
      fields: ['regularOpeningHours', 'utcOffsetMinutes', 'businessStatus', 'primaryTypeDisplayName', 'priceLevel', 'editorialSummary', 'googleMapsURI', ...SERVES.map(([key]) => key as string)],
    });
    const openNow = place.businessStatus && place.businessStatus !== 'OPERATIONAL' ? false : isOpenAt(place.regularOpeningHours, place.utcOffsetMinutes, new Date());
    return {
      hours: place.regularOpeningHours?.weekdayDescriptions,
      openNow: openNow ?? undefined,
      typeLabel: place.primaryTypeDisplayName ?? undefined,
      priceLevel: place.priceLevel ? PRICE_LEVEL[place.priceLevel] : undefined,
      summary: place.editorialSummary ?? undefined,
      serves: SERVES.filter(([key]) => place[key] === true).map(([, label]) => label),
      mapsUrl: place.googleMapsURI ?? undefined,
    };
  },
};

let current: Geocoder | null = null;

/** 직접 바꾼 것 → 구글 키가 있으면 구글 Places → 없으면 OpenStreetMap */
export function getGeocoder(): Geocoder {
  return current ?? (hasGoogleMaps() ? googlePlacesGeocoder : nominatimGeocoder);
}

export function setGeocoder(geocoder: Geocoder): void {
  current = geocoder;
}

/** 한글이 들어 있는지 (못 찾았을 때 영어 이름 안내용) */
export function hasHangul(text: string): boolean {
  return /[ㄱ-힝]/.test(text);
}

/** 구글 지도에서 이 장소를 여는 공식 링크 (키 필요 없음) */
export function googleMapsSearchUrl(name: string, where?: string): string {
  return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent([name, where].filter(Boolean).join(' '))}`;
}

/**
 * 지도에서 고른 한 곳을 구글 지도에서 여는 공식 링크(Maps URLs, 키 필요 없음).
 * 휴대폰에 구글 지도 앱이 있으면 앱으로, 없으면 브라우저로 열려요.
 * 구글에서 찾은 곳은 장소 ID로 정확히 그곳을, OpenStreetMap에서 찾은 곳은 좌표로 열어요.
 */
export function googleMapsPlaceUrl(result: Pick<GeocodeResult, 'id' | 'name' | 'lat' | 'lng'>): string {
  if (result.id.startsWith('google:')) {
    const placeId = result.id.slice('google:'.length);
    return `https://www.google.com/maps/search/?api=1&query=${encodeURIComponent(result.name)}&query_place_id=${encodeURIComponent(placeId)}`;
  }
  return `https://www.google.com/maps/search/?api=1&query=${result.lat.toFixed(6)}%2C${result.lng.toFixed(6)}`;
}

/** 두 곳 사이 길찾기를 구글 지도에서 여는 주소(새 창). 앱 안 시간은 직선거리 어림이라, 실제 노선·시간은 여기서 확인해요. */
export function mapsDirectionsUrl(from: { lat: number; lng: number }, to: { lat: number; lng: number }, mode: 'walk' | 'transit' | 'drive'): string {
  const point = (value: { lat: number; lng: number }) => `${value.lat.toFixed(6)}%2C${value.lng.toFixed(6)}`;
  const travel = { walk: 'walking', transit: 'transit', drive: 'driving' }[mode];
  return `https://www.google.com/maps/dir/?api=1&origin=${point(from)}&destination=${point(to)}&travelmode=${travel}`;
}
