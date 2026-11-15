/** 좌표 계산 순수 함수 */

export interface LatLng {
  lat: number;
  lng: number;
}

const EARTH_RADIUS_KM = 6371;
const toRad = (deg: number) => (deg * Math.PI) / 180;

/** 두 좌표 사이 직선거리(km) */
export function haversineKm(a: LatLng, b: LatLng): number {
  const dLat = toRad(b.lat - a.lat);
  const dLng = toRad(b.lng - a.lng);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(toRad(a.lat)) * Math.cos(toRad(b.lat)) * Math.sin(dLng / 2) ** 2;
  return 2 * EARTH_RADIUS_KM * Math.asin(Math.min(1, Math.sqrt(h)));
}

/** 이 거리(직선, km)를 넘으면 도시 안 이동이 아니라서(기차·비행기) 시간을 추정하지 않아요. */
export const MAX_ESTIMATE_KM = 50;

/**
 * 추정 이동 시간(분). 직선거리에 우회 계수 1.3을 곱하고,
 * 걷기(시속 4.5km)와 대중교통(시속 18km + 대기 8분) 중 빠른 쪽으로 봐요 (약 0.8km부터 대중교통).
 * 화면에는 항상 "추정"이라고 표시해요. 5분 단위로 올림.
 *
 * 추정할 수 없으면 `null`이에요 — 좌표가 하나라도 없거나, 직선거리가 {@link MAX_ESTIMATE_KM}를 넘을 때.
 * 그럴 때 시간을 지어내지 않고 화면이 "이동시간 확인 필요"라고 말해요 (PRD AC-ID3-1, R-SC4).
 */
export function estimateTravelMinutes(a: LatLng | undefined, b: LatLng | undefined): number | null {
  if (!a || !b) return null;
  const straight = haversineKm(a, b);
  if (straight > MAX_ESTIMATE_KM) return null;
  const km = straight * 1.3;
  if (km < 0.05) return 0;
  // 걷기와 대중교통 중 빠른 쪽 (둘 다 거리에 따라 늘어나므로 거리가 멀수록 시간이 줄어드는 일이 없어요)
  const minutes = Math.min((km / 4.5) * 60, (km / 18) * 60 + 8);
  return Math.max(5, Math.ceil(minutes / 5) * 5);
}

export function hasCoords<T extends { lat?: number; lng?: number }>(value: T | undefined): value is T & LatLng {
  return !!value && typeof value.lat === 'number' && typeof value.lng === 'number';
}
