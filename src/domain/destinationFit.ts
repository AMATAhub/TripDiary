/**
 * 담은 장소가 여행지에서 너무 멀리 있는지 살펴봐요. 막지 않고 알려 주기만 해요.
 * 좌표가 있는 여행지와 좌표가 있는 장소끼리만 비교하고, 하나라도 빠지면 판단하지 않아요.
 */
import { haversineKm, hasCoords } from './geo';
import { josa } from './schedule';
import type { Place, Trip } from './types';

/** 어느 여행지 도시에서도 이 거리(km)보다 멀면 "여행지에서 멀어요" */
export const FAR_FROM_DESTINATION_KM = 80;

export const FAR_PLACE_CHIP = '여행지에서 멀어요';

export interface FarPlace {
  place: Place;
  /** 가장 가까운 여행지까지의 직선거리(km, 반올림) */
  km: number;
  /** 가장 가까운 여행지 도시 */
  city: string;
}

export function placesFarFromDestinations(trip: Pick<Trip, 'places' | 'destinations'>, thresholdKm: number = FAR_FROM_DESTINATION_KM): FarPlace[] {
  const anchors = trip.destinations.filter(hasCoords);
  if (anchors.length === 0) return [];
  const out: FarPlace[] = [];
  for (const place of trip.places) {
    if (!hasCoords(place)) continue;
    let best: { km: number; city: string } | null = null;
    for (const anchor of anchors) {
      const km = haversineKm(place, anchor);
      if (!best || km < best.km) best = { km, city: anchor.city };
    }
    if (best && best.km > thresholdKm) out.push({ place, km: Math.round(best.km), city: best.city });
  }
  return out;
}

/** 안내 한 줄. 장소 이름은 최대 3곳까지만 보여 줘요. */
export function farPlacesMessage(far: readonly FarPlace[], destinationNames: string): string {
  const names = far.slice(0, 3).map((entry) => entry.place.name).join(', ');
  const more = far.length > 3 ? ` 외 ${far.length - 3}곳` : '';
  return `${josa(`${names}${more}`, '은/는')} ${destinationNames}에서 멀어요. 다른 도시의 장소일 수 있어요. 그대로 써도 괜찮아요.`;
}
