/**
 * 사진 동선 "직접 그리기 / 자동 그리기" (순수 함수, React 없음).
 * EXIF 위치가 없는 사진에 담은 장소의 좌표로 추정 위치(PhotoMeta.routePin)를 정해요. EXIF 칸은 건드리지 않아요.
 *
 * 자동 그리기 규칙 (확실한 것부터):
 * 1. 사진에 이미 연결된 담은 장소(placeId)에 좌표가 있으면 그곳.
 * 2. 촬영 시각이 있는 사진: 그 날 일정·방문 기록 중 시각이 가장 가까운 곳(일정 시간 안이면 0분).
 * 3. 촬영 시각이 없는 사진: 가져온 순서대로 그 날 일정·방문 기록에 고르게 나누고, 그곳의 시작 시각을 추정 시각으로 넣어요.
 */
import type { LocalDate } from './date';
import type { PhotoMeta, PhotoRoutePin, Place, Trip } from './types';

export type PinTrip = Pick<Trip, 'places' | 'schedule' | 'visits'>;

/** 그 날 동선의 기준점: 좌표 있는 장소의 일정·방문 기록 (시각순) */
export interface RouteAnchor {
  placeId: string;
  name: string;
  lat: number;
  lng: number;
  /** HH:mm */
  start: string;
  end: string;
}

const located = (place: Place | undefined): place is Place & { lat: number; lng: number } => !!place && typeof place.lat === 'number' && typeof place.lng === 'number';

/** EXIF 위치가 없는 사진인지 (routePin이 있어도 EXIF 기준) */
export function lacksGps(photo: Pick<PhotoMeta, 'lat' | 'lng'>): boolean {
  return photo.lat === undefined || photo.lng === undefined;
}

/** 사진의 촬영 시각(현지 벽시계) HH:mm — 그 날 찍은 것일 때만 */
export function photoClock(photo: Pick<PhotoMeta, 'takenAt'>): string | undefined {
  const match = /^\d{4}-\d{2}-\d{2}T(\d{2}:\d{2})/.exec(photo.takenAt ?? '');
  return match?.[1];
}

export function routeAnchors(trip: PinTrip, date: LocalDate): RouteAnchor[] {
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const anchors: RouteAnchor[] = [];
  for (const item of trip.schedule) {
    const place = byId.get(item.placeId);
    if (item.date !== date || !located(place)) continue;
    anchors.push({ placeId: place.id, name: place.name, lat: place.lat, lng: place.lng, start: item.start, end: item.end && item.end >= item.start ? item.end : item.start });
  }
  for (const visit of trip.visits) {
    const place = visit.placeId ? byId.get(visit.placeId) : undefined;
    if (visit.date !== date || !visit.time || !located(place)) continue;
    // 같은 장소·같은 시각의 일정이 이미 있으면 한 번만
    if (anchors.some((anchor) => anchor.placeId === place.id && anchor.start <= visit.time! && visit.time! <= anchor.end)) continue;
    anchors.push({ placeId: place.id, name: place.name, lat: place.lat, lng: place.lng, start: visit.time, end: visit.time });
  }
  return anchors.sort((a, b) => a.start.localeCompare(b.start) || a.placeId.localeCompare(b.placeId));
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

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

/** 가져온 순서 (시각 없는 사진 나누기) */
const importOrder = (a: PhotoMeta, b: PhotoMeta) => a.createdAt.localeCompare(b.createdAt) || a.fileName.localeCompare(b.fileName) || a.id.localeCompare(b.id);

export type AutoPinResult = { ok: true; pins: Record<string, PhotoRoutePin> } | { ok: false; reason: string };

/**
 * 자동 그리기 제안. 아무것도 저장하지 않아요 — 화면이 미리 채운 뒤 사용자가 저장해요.
 * targets는 그 날 EXIF 위치가 없는 사진이에요.
 */
export function autoRoutePins(targets: readonly PhotoMeta[], trip: PinTrip, date: LocalDate): AutoPinResult {
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  if (!trip.places.some(located)) return { ok: false, reason: '좌표가 있는 담은 장소가 없어 자동으로 그릴 수 없어요. 계획에서 장소를 담거나 직접 그리기로 골라 주세요.' };
  const anchors = routeAnchors(trip, date);
  const pins: Record<string, PhotoRoutePin> = {};
  const untimed: PhotoMeta[] = [];
  for (const photo of targets) {
    const clock = photoClock(photo);
    const linked = photo.placeId ? byId.get(photo.placeId) : undefined;
    if (located(linked)) {
      const anchorTime = anchors.find((anchor) => anchor.placeId === linked.id)?.start;
      const time = clock ? undefined : anchorTime;
      if (clock || time) {
        pins[photo.id] = { lat: linked.lat, lng: linked.lng, placeId: linked.id, source: 'auto', ...(time ? { time } : {}) };
        continue;
      }
    }
    if (anchors.length === 0) continue;
    if (clock) {
      const anchor = nearestAnchor(anchors, clock);
      pins[photo.id] = { lat: anchor.lat, lng: anchor.lng, placeId: anchor.placeId, source: 'auto' };
    } else {
      untimed.push(photo);
    }
  }
  if (anchors.length > 0) {
    const ordered = [...untimed].sort(importOrder);
    ordered.forEach((photo, index) => {
      const anchor = anchors[Math.floor((index * anchors.length) / ordered.length)] as RouteAnchor;
      pins[photo.id] = { lat: anchor.lat, lng: anchor.lng, placeId: anchor.placeId, time: anchor.start, source: 'auto' };
    });
  }
  if (Object.keys(pins).length === 0) return { ok: false, reason: '이 날 일정·방문 기록에 좌표 있는 장소가 없어 자동으로 그릴 수 없어요. 직접 그리기로 장소를 골라 주세요.' };
  return { ok: true, pins };
}

/** 직접 그리기 장소 후보: 그 날 일정 장소 → 그 날 방문 기록 장소 → 나머지 (좌표 있는 곳만, 중복 없이) */
export function pinPlaceOptions(trip: PinTrip, date: LocalDate): (Place & { lat: number; lng: number })[] {
  const ids: string[] = [];
  for (const item of [...trip.schedule].filter((entry) => entry.date === date).sort((a, b) => a.start.localeCompare(b.start))) ids.push(item.placeId);
  for (const visit of trip.visits) if (visit.date === date && visit.placeId) ids.push(visit.placeId);
  for (const place of trip.places) ids.push(place.id);
  const byId = new Map(trip.places.map((place) => [place.id, place]));
  const seen = new Set<string>();
  const out: (Place & { lat: number; lng: number })[] = [];
  for (const id of ids) {
    const place = byId.get(id);
    if (seen.has(id) || !located(place)) continue;
    seen.add(id);
    out.push(place);
  }
  return out;
}
