/**
 * 다이어리 "사진 동선" = "이렇게 다니셨어요" 미리보기와 같은 흐름 엔진(buildPhotoFlow)이에요 (순수 함수, React 없음).
 * 여행에 저장한 사진 정보(PhotoMeta) 전체로 흐름을 한 번 만들고, 다이어리는 고른 날의 FlowDay만 보여 줘요.
 * - 흐름으로 저장한 사진: 그때 정한 순간·근거·시간대·날짜(새벽 사진을 전날 밤으로 묶은 답)·머문 곳 묶음을 그대로 써요.
 * - 이 기능 전에 가져온 사진: EXIF 정보(촬영 시각·시간대·GPS·GPS 시각·기기)로 미리보기와 같은 규칙을 적용해요.
 *   다만 찍은 날짜와 다른 날로 직접 옮긴 사진은 그 날짜를 지켜요.
 * - 장소는 사진에 저장한 연결(placeId)이 먼저, 없으면 엔진이 맞춘 담은 장소예요.
 */
import type { LocalDate } from '@/domain/date';
import { type FlowDay, type FlowMove, type FlowPhotoInput, type FlowStop, type FlowTrip, type TripFlow, buildPhotoFlow } from '@/domain/photoFlow';
import { haversineKm } from '@/domain/geo';
import type { MatchThresholds } from '@/domain/photoMatch';
import type { PhotoMeta, Trip } from '@/domain/types';
import { moveText, stopTimeText } from '@/features/photoflow/flowEdit';
import type { FlowMapLeg } from '@/ui/PhotoFlowMap';

/** 저장한 사진 정보 → 엔진 입력 */
export function flowInputFromMeta(photo: PhotoMeta): FlowPhotoInput {
  const input: FlowPhotoInput = { id: photo.id };
  if (photo.takenAt) input.takenAt = photo.takenAt;
  if (photo.offset) input.offset = photo.offset;
  if (photo.gpsUtc) input.gpsUtc = photo.gpsUtc;
  if (photo.lat !== undefined && photo.lng !== undefined) {
    input.lat = photo.lat;
    input.lng = photo.lng;
  }
  if (photo.device) input.device = photo.device;
  if (photo.instant !== undefined && photo.timeSource && photo.timeSource !== 'none') {
    // 흐름으로 저장한 사진: 그때 확인한 그대로
    input.saved = {
      instant: photo.instant,
      timeSource: photo.timeSource,
      ...(photo.localTimezone ? { timezone: photo.localTimezone } : {}),
      ...(photo.date ? { day: photo.date } : {}),
      ...(photo.stopId ? { stopId: photo.stopId } : {}),
    };
  } else if (photo.date && photo.takenAt && photo.date !== photo.takenAt.slice(0, 10)) {
    // 찍은 날짜와 다른 날로 직접 옮긴 사진은 그 날짜를 지켜요 (같으면 새벽 사진 규칙을 엔진이 적용해요)
    input.saved = { day: photo.date };
  }
  return input;
}

/** 여행 전체 사진 흐름 (다이어리가 날짜를 바꿔도 다시 계산하지 않아요) */
export function diaryFlow(trip: FlowTrip, photos: readonly PhotoMeta[], thresholds: MatchThresholds): TripFlow {
  return buildPhotoFlow(photos.map(flowInputFromMeta), trip, { thresholds });
}

/**
 * 흐름 결과를 바꾸는 여행 칸만 모은 열쇠: 감상·제목처럼 흐름과 상관없는 변경에는 같은 값이에요
 * (저장할 때마다 여행 객체가 새로 만들어져서 참조로는 알 수 없어요).
 */
export function flowTripKey(trip: FlowTrip): string {
  return JSON.stringify([
    trip.startDate,
    trip.endDate,
    trip.timezone,
    trip.places.map((place) => [place.id, place.name, place.lat, place.lng, place.category]),
    trip.schedule.map((item) => [item.id, item.date, item.placeId, item.start, item.end]),
    trip.visits.map((visit) => [visit.id, visit.date, visit.placeId, visit.time]),
    trip.destinations.map((destination) => [destination.city, destination.lat, destination.lng]),
  ]);
}

export interface RouteStop {
  stop: FlowStop;
  /** 앞 머문 곳에서 온 이동 "약 0.4 km · 50분 · 걸어서(추정)" (전날 마지막 곳에서 온 것도) */
  move?: { text: string; flight: boolean };
  /** "09:10–09:40", 새벽이면 "다음 날 01:10" */
  time: string;
  name: string;
  placeId?: string;
  /** 담은 장소까지 거리(m), 장소 좌표가 있을 때만 */
  meters?: number;
  lodging: boolean;
  /** 이미 방문 기록이 있는 곳 */
  recorded: boolean;
}

export interface RouteDay {
  date: LocalDate;
  stops: RouteStop[];
  /** i번째 → i+1번째 머문 곳 이동 (지도 선 모양) */
  legs: FlowMapLeg[];
  /** 날짜에만 둔 사진 (위치 없음 등) */
  dayOnly: number;
}

/** 사진에 저장한 장소 연결 중 가장 많은 것 (여행에 있는 장소만) */
function savedPlace(stop: FlowStop, photos: ReadonlyMap<string, PhotoMeta>, trip: Trip): { id: string; name: string; meters?: number } | undefined {
  const counts = new Map<string, number>();
  for (const id of stop.photoIds) {
    const placeId = photos.get(id)?.placeId;
    if (placeId) counts.set(placeId, (counts.get(placeId) ?? 0) + 1);
  }
  let best: { id: string; count: number } | undefined;
  for (const [id, count] of counts) if (!best || count > best.count) best = { id, count };
  const place = best ? trip.places.find((item) => item.id === best.id) : undefined;
  if (!place) return undefined;
  const meters = place.lat !== undefined && place.lng !== undefined ? Math.round(haversineKm(stop, { lat: place.lat, lng: place.lng }) * 1000) : undefined;
  return { id: place.id, name: place.name, ...(meters !== undefined ? { meters } : {}) };
}

/** 고른 날의 머문 곳 목록 (없으면 null) */
export function routeDay(flow: TripFlow, trip: Trip, photos: readonly PhotoMeta[], date: LocalDate): RouteDay | null {
  const day: FlowDay | undefined = flow.days.find((item) => item.date === date);
  if (!day || day.stops.length === 0) return null;
  const byId = new Map(photos.map((photo) => [photo.id, photo]));
  const visits = trip.visits.filter((visit) => visit.date === date);
  const visitIds = new Set(trip.visits.map((visit) => visit.id));
  const stops = day.stops.map((stop): RouteStop => {
    const place = savedPlace(stop, byId, trip) ?? stop.place;
    const time = stopTimeText(stop, flow);
    const sameDayTimes = !time.startsWith('다음 날') && stop.start <= stop.end;
    const recorded =
      stop.photoIds.some((id) => {
        const visitId = byId.get(id)?.visitId;
        return !!visitId && visitIds.has(visitId);
      }) || visits.some((visit) => (!!place && visit.placeId === place.id) || (sameDayTimes && !!visit.time && visit.time >= stop.start && visit.time <= stop.end));
    const move: FlowMove | undefined = day.moves.find((item) => item.toStopId === stop.id);
    return {
      stop,
      ...(move ? { move: { text: moveText(move), flight: move.mode === 'flight' } } : {}),
      time,
      name: place?.name ?? '이름 없는 곳',
      ...(place ? { placeId: place.id } : {}),
      ...(place?.meters !== undefined ? { meters: place.meters } : {}),
      lodging: stop.kind === 'lodging',
      recorded,
    };
  });
  const legs: FlowMapLeg[] = day.stops.slice(1).map((stop, index) => {
    const from = day.stops[index] as FlowStop;
    return day.moves.find((move) => move.fromStopId === from.id && move.toStopId === stop.id)?.mode === 'flight' ? 'flight' : 'ground';
  });
  return { date, stops, legs, dayOnly: day.dayOnlyPhotoIds.length };
}
