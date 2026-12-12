/**
 * 사진 동선 "직접 그리기 / 자동 그리기" (순수 함수, React 없음).
 * 위치(EXIF GPS)가 없는 사진에 추정 위치(PhotoMeta.routePin)를 정해요. 촬영 시각이 없어도 돼요. EXIF 칸은 건드리지 않아요.
 *
 * 위치: 담은 장소의 좌표 → 좌표 없는 장소는 그 도시(여행지) 좌표로 대신해요(approx). 장소를 모르면 여행지 도시 "어딘가"로 그려요.
 * 시각: 촬영 시각이 있으면 그대로, 없으면 그 장소의 그 날 일정·방문 시각 → 그것도 없으면 고른 순서대로 09:00~21:00에 고르게 놓아요.
 *
 * 자동 그리기 규칙 (확실한 것부터):
 * 1. 사진에 이미 연결된 담은 장소(placeId)가 있으면 그곳.
 * 2. 촬영 시각이 있는 사진: 그 날 일정·방문 기록 중 시각이 가장 가까운 곳(일정 시간 안이면 0분).
 * 3. 촬영 시각이 없는 사진: 가져온 순서대로 그 날 일정·방문 기록에 고르게 나눠요.
 * 4. 그 날 일정·방문 기록이 없으면: 여행지 도시 "어딘가" 한 곳으로 그려요.
 */
import { CITIES } from './countries';
import type { LocalDate } from './date';
import type { PhotoMeta, PhotoRoutePin, Place, Trip } from './types';

export type PinTrip = Pick<Trip, 'places' | 'schedule' | 'visits' | 'destinations'>;

/** 장소 대신 여행지 도시 "어딘가"를 고를 때의 값 */
export const CITY_PIN = '__city';

export interface PinPoint {
  lat: number;
  lng: number;
  /** 장소 좌표가 아니라 도시 좌표로 대신했어요 (거리를 믿을 수 없어요) */
  approx: boolean;
}

/** 그 날 동선의 기준점: 그릴 수 있는 장소의 일정·방문 기록 (시각순) */
export interface RouteAnchor {
  placeId: string;
  /** HH:mm */
  start: string;
  end: string;
}

const hasCoords = (item: { lat?: number; lng?: number } | undefined): item is { lat: number; lng: number } => !!item && typeof item.lat === 'number' && typeof item.lng === 'number';

/** EXIF 위치가 없는 사진인지 (routePin이 있어도 EXIF 기준) */
export function lacksGps(photo: Pick<PhotoMeta, 'lat' | 'lng'>): boolean {
  return photo.lat === undefined || photo.lng === undefined;
}

/** 사진의 촬영 시각(현지 벽시계) HH:mm */
export function photoClock(photo: Pick<PhotoMeta, 'takenAt'>): string | undefined {
  return /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(photo.takenAt ?? '')?.[1];
}

/** 촬영 시각을 전혀 모르는 사진 (그릴 때 시각을 정해 줘야 동선에 놓여요) */
export function needsPinTime(photo: Pick<PhotoMeta, 'takenAt' | 'instant'>): boolean {
  return !photoClock(photo) && photo.instant === undefined;
}

function cityPoint(name: string): { lat: number; lng: number } | undefined {
  const key = name.trim().toLowerCase();
  if (!key) return undefined;
  const city = CITIES.find((entry) => entry.ko === name.trim() || entry.en.toLowerCase() === key);
  return city ? { lat: city.lat, lng: city.lng } : undefined;
}

/** 여행지 도시 좌표 (장소의 도시와 같은 여행지 → 첫 여행지 → 도시 사전) */
export function tripCityPoint(trip: { destinations: readonly { city: string; lat?: number; lng?: number }[] }, cityName = ''): { lat: number; lng: number; name: string } | undefined {
  const same = trip.destinations.find((destination) => cityName && destination.city === cityName);
  const ordered = [...(same ? [same] : []), ...trip.destinations];
  for (const destination of ordered) {
    const point = hasCoords(destination) ? destination : cityPoint(destination.city);
    if (point) return { lat: point.lat, lng: point.lng, name: destination.city };
  }
  const fromName = cityPoint(cityName);
  return fromName ? { ...fromName, name: cityName } : undefined;
}

/** 장소의 그릴 위치: 좌표가 있으면 그대로, 없으면 도시 좌표로 대신 (그것도 없으면 그릴 수 없어요) */
export function placePoint(trip: Pick<Trip, 'destinations'>, place: Place | undefined): PinPoint | undefined {
  if (!place) return undefined;
  if (hasCoords(place)) return { lat: place.lat, lng: place.lng, approx: false };
  const city = tripCityPoint(trip, place.city);
  return city ? { lat: city.lat, lng: city.lng, approx: true } : undefined;
}

/** 고른 값(장소 id 또는 CITY_PIN) → 핀 (시각 빼고) */
export function pinFor(trip: PinTrip, choice: string, source: PhotoRoutePin['source']): PhotoRoutePin | undefined {
  if (choice === CITY_PIN) {
    const city = tripCityPoint(trip);
    return city ? { lat: city.lat, lng: city.lng, approx: true, source } : undefined;
  }
  const place = trip.places.find((item) => item.id === choice);
  const point = placePoint(trip, place);
  if (!point || !place) return undefined;
  return { lat: point.lat, lng: point.lng, placeId: place.id, ...(point.approx ? { approx: true } : {}), source };
}

export function routeAnchors(trip: PinTrip, date: LocalDate): RouteAnchor[] {
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const anchors: RouteAnchor[] = [];
  for (const item of trip.schedule) {
    if (item.date !== date || !placePoint(trip, byId.get(item.placeId))) continue;
    anchors.push({ placeId: item.placeId, start: item.start, end: item.end && item.end >= item.start ? item.end : item.start });
  }
  for (const visit of trip.visits) {
    const time = visit.time;
    if (visit.date !== date || !time || !visit.placeId || !placePoint(trip, byId.get(visit.placeId))) continue;
    if (anchors.some((anchor) => anchor.placeId === visit.placeId && anchor.start <= time && time <= anchor.end)) continue;
    anchors.push({ placeId: visit.placeId, start: time, end: time });
  }
  return anchors.sort((a, b) => a.start.localeCompare(b.start) || a.placeId.localeCompare(b.placeId));
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
const pad = (value: number) => String(value).padStart(2, '0');

/** 시각을 모르는 사진 n장 중 i번째: 09:00~21:00에 고르게 */
export function spreadTime(index: number, count: number): string {
  const minutes = 9 * 60 + (count <= 1 ? 3 * 60 : Math.round((index * 12 * 60) / (count - 1)));
  return `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
}

function nearestAnchor(anchors: readonly RouteAnchor[], time: string): RouteAnchor {
  const at = minutesOf(time);
  let best = anchors[0] as RouteAnchor;
  let bestGap = Infinity;
  for (const anchor of anchors) {
    const start = minutesOf(anchor.start);
    const end = minutesOf(anchor.end);
    const gap = at < start ? start - at : at > end ? at - end : 0;
    if (gap < bestGap) {
      best = anchor;
      bestGap = gap;
    }
  }
  return best;
}

/** 그 장소의 그 날 일정·방문 시각 (시각을 모르는 사진에 넣어요) */
export function placeTimeOn(trip: PinTrip, placeId: string | undefined, date: LocalDate): string | undefined {
  if (!placeId) return undefined;
  return routeAnchors(trip, date).find((anchor) => anchor.placeId === placeId)?.start;
}

/** 가져온 순서 (시각 없는 사진 나누기) */
export const importOrder = (a: PhotoMeta, b: PhotoMeta) => a.createdAt.localeCompare(b.createdAt) || a.fileName.localeCompare(b.fileName) || a.id.localeCompare(b.id);

export type AutoPinResult = { ok: true; pins: Record<string, PhotoRoutePin> } | { ok: false; reason: string };

/**
 * 자동 그리기 제안. 아무것도 저장하지 않아요 — 화면이 미리 채운 뒤 사용자가 저장해요.
 * targets는 그 날 EXIF 위치가 없는 사진이에요. 촬영 시각이 없는 사진에는 time을 넣어요.
 */
export function autoRoutePins(targets: readonly PhotoMeta[], trip: PinTrip, date: LocalDate): AutoPinResult {
  const anchors = routeAnchors(trip, date);
  const pins: Record<string, PhotoRoutePin> = {};
  const untimed: PhotoMeta[] = [];
  const rest: PhotoMeta[] = [];
  for (const photo of targets) {
    const clock = photoClock(photo);
    const linked = photo.placeId ? pinFor(trip, photo.placeId, 'auto') : undefined;
    if (linked) {
      const time = needsPinTime(photo) ? placeTimeOn(trip, photo.placeId, date) : undefined;
      if (!needsPinTime(photo) || time) {
        pins[photo.id] = { ...linked, ...(time ? { time } : {}) };
        continue;
      }
    }
    if (anchors.length === 0) {
      rest.push(photo);
      continue;
    }
    if (clock) {
      const anchor = nearestAnchor(anchors, clock);
      pins[photo.id] = pinFor(trip, anchor.placeId, 'auto') as PhotoRoutePin;
    } else if (photo.instant !== undefined) {
      rest.push(photo);
    } else {
      untimed.push(photo);
    }
  }
  const ordered = [...untimed].sort(importOrder);
  ordered.forEach((photo, index) => {
    const anchor = anchors[Math.floor((index * anchors.length) / ordered.length)] as RouteAnchor;
    pins[photo.id] = { ...(pinFor(trip, anchor.placeId, 'auto') as PhotoRoutePin), time: anchor.start };
  });
  // 그 날 일정·방문 기록이 없으면 여행지 도시 "어딘가" 한 곳으로 (시각 없는 사진은 순서대로 고르게)
  if (rest.length > 0) {
    const city = pinFor(trip, CITY_PIN, 'auto');
    if (!city) return Object.keys(pins).length > 0 ? { ok: true, pins } : { ok: false, reason: '여행지 도시의 위치를 알 수 없어 자동으로 그릴 수 없어요. 여행 편집에서 여행지를 정하거나 직접 그리기로 장소를 골라 주세요.' };
    const noTime = [...rest].filter(needsPinTime).sort(importOrder);
    for (const photo of rest) {
      const at = noTime.indexOf(photo);
      pins[photo.id] = { ...city, ...(at >= 0 ? { time: spreadTime(at, noTime.length) } : {}) };
    }
  }
  return { ok: true, pins };
}

/** 직접 그리기 후보: 그 날 일정 장소 → 그 날 방문 기록 장소 → 나머지 (그릴 수 있는 곳만, 중복 없이) */
export function pinPlaceOptions(trip: PinTrip, date: LocalDate): { place: Place; approx: boolean }[] {
  const ids: string[] = [];
  for (const item of [...trip.schedule].filter((entry) => entry.date === date).sort((a, b) => a.start.localeCompare(b.start))) ids.push(item.placeId);
  for (const visit of trip.visits) if (visit.date === date && visit.placeId) ids.push(visit.placeId);
  for (const place of trip.places) ids.push(place.id);
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const seen = new Set<string>();
  const out: { place: Place; approx: boolean }[] = [];
  for (const id of ids) {
    const place = byId.get(id);
    const point = placePoint(trip, place);
    if (seen.has(id) || !place || !point) continue;
    seen.add(id);
    out.push({ place, approx: point.approx });
  }
  return out;
}
