/**
 * 사진 동선 "직접 그리기 / 자동 그리기" (순수 함수, React 없음).
 * 위치(EXIF GPS)가 없는 사진에 추정 위치(PhotoMeta.routePin)를 정해요. 촬영 시각이 없어도 돼요. EXIF 칸은 건드리지 않아요.
 *
 * 위치: 담은 장소의 좌표 → 좌표 없는 장소는 그 도시(여행지) 좌표로 대신해요(approx). 장소를 모르면 여행지 도시 "어딘가"로 그려요.
 *       도시 위치도 모르면 좌표 없이 순서만 그려요 (0,0을 넣지 않아요).
 * 시각: 촬영 시각이 있으면 그대로, 없으면 올린 순서에서 앞뒤 사진·일정에 맞춰 정해요 (photoSequence).
 *
 * 자동 그리기 규칙 (확실한 것부터):
 * 1. 사진에 이미 연결된 담은 장소(placeId)가 있으면 그곳.
 * 2. 촬영 시각이 있는 사진: 시각이 가장 가까운 근거 하나 — 위치가 있는 다른 사진(45분 안, 앞뒤 사진이 같은 곳이면 3시간 안)
 *    → 방문 기록 → 일정(90분 안) 순으로 더 믿어요. 가까운 근거가 없으면 먼 일정에 억지로 붙이지 않고 "장소 모름"이에요.
 * 3. 촬영 시각이 없는 사진: 가져온 순서에서 앞뒤 사진 사이에 놓고, 비슷한 사진끼리 묶어 일정 순서에 맞춰요.
 */
import { NAMED_CITIES, CITIES, findCity } from './countries';
import type { LocalDate } from './date';
import { type LatLng, haversineKm } from './geo';
import { zonedParts, knownTimeZone } from './photoFlowTime';
import type { PhotoLook } from './photoLook';
import { type SequencePhoto, sequencePhotos, spreadTime } from './photoSequence';
import type { PhotoMeta, PhotoRoutePin, Place, Trip } from './types';

export { spreadTime };

export type PinTrip = Pick<Trip, 'places' | 'schedule' | 'visits' | 'destinations'> & Partial<Pick<Trip, 'timezone'>>;

/** 장소 대신 여행지 도시 "어딘가"를 고를 때의 값 */
export const CITY_PIN = '__city';
/** 위치가 있는 다른 사진과 같은 곳을 고를 때의 값 앞부분 (뒤는 그 사진 id) */
export const SPOT_PIN = '__photo:';

/** 자동 그리기로 묶은 머문 곳 id 앞부분 (사진으로 흐름 채우기로 그린 묶음과 달리, 사진을 더 올려도 다시 나누지 않아요) */
export const DRAW_STOP = 'draw~';

export interface PinPoint {
  /** 도시 위치도 모르면 없어요 */
  lat?: number;
  lng?: number;
  /** 장소 좌표가 아니라 도시 좌표로 대신했어요 (거리를 믿을 수 없어요) */
  approx: boolean;
}

/** 그 날 동선의 기준점: 그릴 수 있는 장소의 일정·방문 기록 (시각순) */
export interface RouteAnchor {
  placeId: string;
  /** HH:mm */
  start: string;
  end: string;
  /** 일정(계획)인지 다녀온 기록인지 */
  kind: 'schedule' | 'visit';
}

/** 그 날 위치가 있는 사진이 모인 자리 ("14:03 사진과 같은 곳") */
export interface PhotoSpot {
  /** 그 자리 첫 사진 id */
  id: string;
  lat: number;
  lng: number;
  /** 첫 사진의 시각 HH:mm */
  time: string;
  placeId?: string;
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

type CityTrip = { destinations: readonly { city: string; countryCode?: string; lat?: number; lng?: number }[]; places?: readonly { lat?: number; lng?: number }[] };

/**
 * 여행지 도시 좌표: 장소의 도시와 같은 여행지 → 여행지 좌표·도시 사전 → 담은 장소들의 가운데 → 같은 나라의 도시.
 * 끝까지 모르면 undefined — 자리만 잡는 값이라 거리·이동 수단에는 쓰지 않아요.
 */
export function tripCityPoint(trip: CityTrip, cityName = ''): { lat: number; lng: number; name: string } | undefined {
  const same = trip.destinations.find((destination) => cityName && destination.city === cityName);
  const ordered = [...(same ? [same] : []), ...trip.destinations];
  for (const destination of ordered) {
    const point = hasCoords(destination) ? destination : findCity(destination.city);
    if (point) return { lat: point.lat, lng: point.lng, name: destination.city };
  }
  const fromName = findCity(cityName);
  if (fromName) return { lat: fromName.lat, lng: fromName.lng, name: cityName };
  const name = ordered[0]?.city ?? '';
  const located = (trip.places ?? []).filter(hasCoords);
  if (located.length > 0) {
    // 가운데 값(중앙값): 멀리 떨어진 장소 하나에 끌려가지 않아요
    const middle = (values: number[]) => values.sort((a, b) => a - b)[Math.floor(values.length / 2)] as number;
    return { lat: middle(located.map((place) => place.lat)), lng: middle(located.map((place) => place.lng)), name };
  }
  const code = ordered.find((destination) => destination.countryCode)?.countryCode;
  const country = code ? [...CITIES, ...NAMED_CITIES].find((city) => city.countryCode === code) : undefined;
  return country ? { lat: country.lat, lng: country.lng, name } : undefined;
}

/** 장소의 그릴 위치: 좌표가 있으면 그대로, 없으면 도시 좌표로 대신 (그것도 모르면 좌표 없이) */
export function placePoint(trip: CityTrip, place: Place | undefined): PinPoint | undefined {
  if (!place) return undefined;
  if (hasCoords(place)) return { lat: place.lat, lng: place.lng, approx: false };
  const city = tripCityPoint(trip, place.city);
  return { ...(city ? { lat: city.lat, lng: city.lng } : {}), approx: true };
}

/** 고른 값(장소 id · CITY_PIN · SPOT_PIN+사진 id) → 핀 (시각 빼고) */
export function pinFor(trip: PinTrip, choice: string, source: PhotoRoutePin['source'], spots: readonly PhotoSpot[] = []): PhotoRoutePin | undefined {
  if (choice === CITY_PIN) {
    const city = tripCityPoint(trip);
    return { ...(city ? { lat: city.lat, lng: city.lng } : {}), approx: true, source };
  }
  if (choice.startsWith(SPOT_PIN)) {
    const spot = spots.find((item) => item.id === choice.slice(SPOT_PIN.length));
    return spot ? { lat: spot.lat, lng: spot.lng, ...(spot.placeId ? { placeId: spot.placeId } : {}), source } : undefined;
  }
  const place = trip.places.find((item) => item.id === choice);
  const point = placePoint(trip, place);
  if (!point || !place) return undefined;
  return { ...(point.lat !== undefined ? { lat: point.lat, lng: point.lng } : {}), placeId: place.id, ...(point.approx ? { approx: true } : {}), source };
}

export function routeAnchors(trip: PinTrip, date: LocalDate): RouteAnchor[] {
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const anchors: RouteAnchor[] = [];
  for (const item of trip.schedule) {
    if (item.date !== date || !placePoint(trip, byId.get(item.placeId))) continue;
    anchors.push({ placeId: item.placeId, start: item.start, end: item.end && item.end >= item.start ? item.end : item.start, kind: 'schedule' });
  }
  for (const visit of trip.visits) {
    const time = visit.time;
    if (visit.date !== date || !time || !visit.placeId || !placePoint(trip, byId.get(visit.placeId))) continue;
    const planned = anchors.find((anchor) => anchor.placeId === visit.placeId && anchor.start <= time && time <= anchor.end);
    // 일정대로 다녀온 기록이 있으면 그 일정을 더 믿어요
    if (planned) planned.kind = 'visit';
    else anchors.push({ placeId: visit.placeId, start: time, end: time, kind: 'visit' });
  }
  return anchors.sort((a, b) => a.start.localeCompare(b.start) || a.placeId.localeCompare(b.placeId));
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
/** 그 장소의 그 날 일정·방문 시각 (시각을 모르는 사진에 넣어요) */
export function placeTimeOn(trip: PinTrip, placeId: string | undefined, date: LocalDate): string | undefined {
  if (!placeId) return undefined;
  return routeAnchors(trip, date).find((anchor) => anchor.placeId === placeId)?.start;
}

/** 가져온 순서 (시각 없는 사진 나누기) */
export const importOrder = (a: PhotoMeta, b: PhotoMeta) => a.createdAt.localeCompare(b.createdAt) || a.fileName.localeCompare(b.fileName) || a.id.localeCompare(b.id);

/** 가까운 GPS 사진으로 볼 시간 (분) */
const SPOT_LIMIT_MIN = 45;
/** 앞뒤 GPS 사진이 같은 자리이면 그 사이 이만큼까지는 그곳에 있던 것으로 봐요 */
const STAY_LIMIT_MIN = 180;
/** 일정·방문 기록으로 볼 시간 (분) */
const ANCHOR_LIMIT_MIN = 90;
const SAME_SPOT_KM = 0.3;
/** 근거마다 더 못 믿는 만큼 (분으로 환산): 사진 위치 0, 다녀온 기록 5, 계획 20 */
const TRUST = { visit: 5, schedule: 20 } as const;

/** 사진의 현지 시각 HH:mm (촬영 시각 → 저장한 순간) */
function clockOn(photo: PhotoMeta, timeZone: string | undefined): string | undefined {
  const wall = photoClock(photo);
  if (wall || photo.instant === undefined) return wall;
  const zone = photo.localTimezone ?? timeZone;
  return zone && knownTimeZone(zone) ? zonedParts(photo.instant, zone).time : undefined;
}

type Located = PhotoMeta & LatLng;
const located = (photo: PhotoMeta): photo is Located => !lacksGps(photo);

/** 그 날 위치가 있는 사진들을 자리마다 하나씩 (시각순, 300m 안이면 같은 자리) */
export function photoSpots(dayPhotos: readonly PhotoMeta[], timeZone?: string): PhotoSpot[] {
  const spots: PhotoSpot[] = [];
  const timed = dayPhotos.filter(located).flatMap((photo) => {
    const time = clockOn(photo, timeZone);
    return time ? [{ photo, time }] : [];
  });
  for (const { photo, time } of timed.sort((a, b) => a.time.localeCompare(b.time) || importOrder(a.photo, b.photo))) {
    const same = spots.find((spot) => haversineKm(spot, photo) <= SAME_SPOT_KM);
    if (!same) spots.push({ id: photo.id, lat: photo.lat, lng: photo.lng, time, ...(photo.placeId ? { placeId: photo.placeId } : {}) });
    else if (!same.placeId && photo.placeId) same.placeId = photo.placeId;
  }
  return spots;
}

/** 이 핀이 가리키는 자리 (300m 안에서 가장 가까운 것) */
export function spotOfPin(pin: Pick<PhotoRoutePin, 'lat' | 'lng' | 'approx'>, spots: readonly PhotoSpot[]): PhotoSpot | undefined {
  if (pin.approx || !hasCoords(pin)) return undefined;
  let best: { spot: PhotoSpot; km: number } | undefined;
  for (const spot of spots) {
    const km = haversineKm(pin, spot);
    if (km <= SAME_SPOT_KM && (!best || km < best.km)) best = { spot, km };
  }
  return best?.spot;
}

export interface AutoPins {
  pins: Record<string, PhotoRoutePin>;
  /**
   * 핀과 함께 저장할 머문 곳 id (사진 id → 머문 곳 id): 가까운 사진의 자리를 빌린 사진은 그 사진의 머문 곳,
   * 장소를 모르는 사진끼리 비슷해서 한 곳으로 본 묶음은 draw~로 시작하는 새 머문 곳이에요.
   */
  stops: Record<string, string>;
}

/**
 * 자동 그리기 제안. 아무것도 저장하지 않아요 — 화면이 미리 채운 뒤 사용자가 저장해요.
 * targets는 그 날 EXIF 위치가 없는 사진, dayPhotos는 그 날 사진 전부예요. 촬영 시각이 없는 사진에는 time을 넣어요.
 */
export function autoRoutePins(targets: readonly PhotoMeta[], trip: PinTrip, date: LocalDate, { dayPhotos = targets, looks }: { dayPhotos?: readonly PhotoMeta[]; looks?: ReadonlyMap<string, PhotoLook> } = {}): AutoPins {
  const anchors = routeAnchors(trip, date);
  const pins: Record<string, PhotoRoutePin> = {};
  const stops: Record<string, string> = {};
  const clocked = dayPhotos.filter(located).flatMap((photo) => {
    const time = clockOn(photo, trip.timezone);
    return time ? [{ photo, at: minutesOf(time) }] : [];
  }).sort((a, b) => a.at - b.at);

  /** 시각을 아는 사진의 위치 근거 중 가장 가까운 것 */
  const placeByTime = (at: number): { pin: PhotoRoutePin; stopId?: string } => {
    let best: { cost: number; pin: () => PhotoRoutePin | undefined; stopId?: string } | undefined;
    const offer = (cost: number, pin: () => PhotoRoutePin | undefined, stopId?: string) => {
      if (!best || cost < best.cost) best = { cost, pin, ...(stopId ? { stopId } : {}) };
    };
    const before = clocked.filter((item) => item.at <= at).at(-1);
    const after = clocked.find((item) => item.at >= at);
    const stayed = before && after && after.at - before.at <= STAY_LIMIT_MIN && haversineKm(before.photo, after.photo) <= SAME_SPOT_KM;
    for (const near of [before, after]) {
      if (!near) continue;
      const gap = Math.abs(near.at - at);
      if (gap > SPOT_LIMIT_MIN && !stayed) continue;
      offer(stayed ? Math.min(gap, 10) : gap, () => ({ lat: near.photo.lat, lng: near.photo.lng, ...(near.photo.placeId ? { placeId: near.photo.placeId } : {}), source: 'auto' }), near.photo.stopId);
    }
    for (const anchor of anchors) {
      const start = minutesOf(anchor.start);
      const end = minutesOf(anchor.end);
      const gap = at < start ? start - at : at > end ? at - end : 0;
      if (gap <= ANCHOR_LIMIT_MIN) offer(gap + TRUST[anchor.kind], () => pinFor(trip, anchor.placeId, 'auto'));
    }
    const pin = best?.pin();
    return pin ? { pin, ...(best?.stopId ? { stopId: best.stopId } : {}) } : { pin: pinFor(trip, CITY_PIN, 'auto') as PhotoRoutePin };
  };

  const untimed: PhotoMeta[] = [];
  for (const photo of targets) {
    const linked = photo.placeId ? pinFor(trip, photo.placeId, 'auto') : undefined;
    const clock = clockOn(photo, trip.timezone);
    if (clock || photo.instant !== undefined) {
      const near = !linked && clock ? placeByTime(minutesOf(clock)) : undefined;
      pins[photo.id] = linked ?? near?.pin ?? (pinFor(trip, CITY_PIN, 'auto') as PhotoRoutePin);
      if (near?.stopId) stops[photo.id] = near.stopId;
      continue;
    }
    const time = linked ? placeTimeOn(trip, photo.placeId, date) : undefined;
    if (linked && time) pins[photo.id] = { ...linked, time };
    else untimed.push(photo);
  }
  if (untimed.length === 0) return { pins, stops };

  // 시각 없는 사진: 그 날 사진 전부를 가져온 순서로 놓고, 앞뒤 사진·일정에 맞춰요
  const pending = new Set(untimed.map((photo) => photo.id));
  const byPlace = new Map(trip.places.map((place) => [place.id, place]));
  const photos = [...dayPhotos, ...untimed.filter((photo) => !dayPhotos.includes(photo))].sort(importOrder).flatMap((photo): SequencePhoto[] => {
    const look = looks?.get(photo.id);
    const base = { input: { id: photo.id, ...(located(photo) ? { lat: photo.lat, lng: photo.lng } : {}) }, fileName: photo.fileName, ...(look ? { look } : {}) };
    if (pending.has(photo.id)) return [base];
    const time = clockOn(photo, trip.timezone);
    return time ? [{ ...base, known: { date, time, instant: photo.instant ?? minutesOf(time) * 60_000 } }] : [];
  });
  // 순간을 아는 사진과 벽시계만 아는 사진이 섞이면 벽시계로 통일해요 (같은 날이라 비교할 수 있어요)
  if (photos.some((photo) => photo.known && photo.known.instant < 86_400_000)) for (const photo of photos) if (photo.known) photo.known.instant = minutesOf(photo.known.time) * 60_000;
  const city = tripCityPoint(trip);
  const { placed } = sequencePhotos({
    photos,
    days: [date],
    ...(city ? { point: { lat: city.lat, lng: city.lng } } : {}),
    schedule: () => anchors.map((anchor) => {
      const place = byPlace.get(anchor.placeId);
      return { placeId: anchor.placeId, start: anchor.start, end: anchor.end, ...(hasCoords(place) ? { point: { lat: place.lat, lng: place.lng } } : {}) };
    }),
    hintEvery: true,
    // 모습을 못 읽은 사진이 있으면 비슷하다고 짐작하지 않고 한 장씩 나눠 놓아요
    ...(untimed.every((photo) => looks?.has(photo.id)) ? {} : { tightness: 'fine' as const }),
  });
  for (const photo of untimed) {
    const at = placed.get(photo.id);
    const time = at?.time ?? spreadTime(untimed.indexOf(photo), untimed.length);
    const linked = photo.placeId ? pinFor(trip, photo.placeId, 'auto') : undefined;
    const hinted = at?.hintPlaceId ? pinFor(trip, at.hintPlaceId, 'auto') : undefined;
    if (linked || hinted) pins[photo.id] = { ...((linked ?? hinted) as PhotoRoutePin), time };
    else if (at?.guess && hasCoords(at)) pins[photo.id] = { lat: at.lat, lng: at.lng, source: 'auto', time };
    else {
      pins[photo.id] = { ...(pinFor(trip, CITY_PIN, 'auto') as PhotoRoutePin), time };
      if (at?.stopId) stops[photo.id] = `${DRAW_STOP}${at.stopId.slice(at.stopId.indexOf('~') + 1)}`;
    }
  }
  return { pins, stops };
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
