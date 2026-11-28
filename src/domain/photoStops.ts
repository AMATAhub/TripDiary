/**
 * 사진 동선: 하루 사진을 촬영 위치·시각으로 묶어 "머문 곳" 목록을 만들어요 (순수 함수).
 * - 시각은 여행지 현지 시각(photoLocalMoment)으로 정렬해요.
 * - 위치가 있는 사진끼리, 묶음 중심에서 STOP_RADIUS_M 안이고 앞 사진과 STOP_GAP_MIN 안이면 같은 곳이에요.
 * - 위치가 없는 사진은 바로 앞 묶음과 STOP_GAP_MIN 안이면 그 묶음에 넣고, 아니면 동선에서 빼요(날짜에는 그대로 있어요).
 * - 머문 곳마다 가장 가까운 담은 장소(NEAR_PLACE_M 안)와, 그 장소에 이미 방문 기록이 있는지 알려줘요.
 * 이 모듈은 아무것도 고치지 않아요.
 */
import { haversineKm } from './geo';
import { photoLocalMoment } from './photoMatch';
import type { PhotoMeta, Trip } from './types';

export const STOP_RADIUS_M = 250;
export const STOP_GAP_MIN = 60;
export const NEAR_PLACE_M = 300;

export interface PhotoStop {
  /** HH:mm (현지) */
  start: string;
  end: string;
  photoIds: string[];
  lat: number;
  lng: number;
  /** 가장 가까운 담은 장소 (NEAR_PLACE_M 안) */
  place?: { id: string; name: string; meters: number };
  /** 그날 이 장소(또는 이 시간대)에 방문 기록이 이미 있는지 */
  recorded: boolean;
  /** 앞 머문 곳에서 온 직선거리(km) */
  fromPrevKm?: number;
}

const minutesOf = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

export function photoStops(trip: Trip, date: string, photos: readonly PhotoMeta[]): PhotoStop[] {
  const day = photos
    .filter((photo) => photo.date === date)
    .map((photo) => ({ photo, time: photoLocalMoment(photo, trip.timezone)?.time?.slice(0, 5) }))
    .filter((entry): entry is { photo: PhotoMeta; time: string } => !!entry.time)
    .sort((a, b) => a.time.localeCompare(b.time));

  interface Draft { start: string; end: string; ids: string[]; points: { lat: number; lng: number }[] }
  const drafts: Draft[] = [];
  for (const { photo, time } of day) {
    const last = drafts.at(-1);
    const near = last && minutesOf(time) - minutesOf(last.end) <= STOP_GAP_MIN;
    if (photo.lat === undefined || photo.lng === undefined) {
      if (last && near) {
        last.ids.push(photo.id);
        last.end = time;
      }
      continue;
    }
    const point = { lat: photo.lat, lng: photo.lng };
    if (last && near && last.points.length > 0) {
      const center = centroid(last.points);
      if (haversineKm(center, point) * 1000 <= STOP_RADIUS_M) {
        last.ids.push(photo.id);
        last.points.push(point);
        last.end = time;
        continue;
      }
    }
    drafts.push({ start: time, end: time, ids: [photo.id], points: [point] });
  }

  const visits = trip.visits.filter((visit) => visit.date === date);
  const stops: PhotoStop[] = [];
  for (const draft of drafts) {
    if (draft.points.length === 0) continue;
    const center = centroid(draft.points);
    let best: PhotoStop['place'];
    for (const place of trip.places) {
      if (place.lat === undefined || place.lng === undefined) continue;
      const meters = Math.round(haversineKm(center, { lat: place.lat, lng: place.lng }) * 1000);
      if (meters <= NEAR_PLACE_M && (!best || meters < best.meters)) best = { id: place.id, name: place.name, meters };
    }
    const recorded = visits.some((visit) => (best && visit.placeId === best.id) || (visit.time && visit.time >= draft.start && visit.time <= draft.end));
    const prev = stops.at(-1);
    stops.push({
      start: draft.start,
      end: draft.end,
      photoIds: draft.ids,
      lat: Number(center.lat.toFixed(5)),
      lng: Number(center.lng.toFixed(5)),
      place: best,
      recorded,
      fromPrevKm: prev ? Math.round(haversineKm(prev, center) * 10) / 10 : undefined,
    });
  }
  return stops;
}

function centroid(points: readonly { lat: number; lng: number }[]): { lat: number; lng: number } {
  const sum = points.reduce((acc, point) => ({ lat: acc.lat + point.lat, lng: acc.lng + point.lng }), { lat: 0, lng: 0 });
  return { lat: sum.lat / points.length, lng: sum.lng / points.length };
}
