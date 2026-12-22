/**
 * 다이어리 "사진 동선" = "이렇게 다니셨어요" 미리보기와 같은 흐름 엔진(buildPhotoFlow)이에요 (순수 함수, React 없음).
 * 여행에 저장한 사진 정보(PhotoMeta) 전체로 흐름을 한 번 만들고, 다이어리는 고른 날의 FlowDay만 보여 줘요.
 * - 흐름으로 저장한 사진: 그때 정한 순간·근거·시간대·날짜(새벽 사진을 전날 밤으로 묶은 답)·머문 곳 묶음을 그대로 써요.
 * - 흐름 밖에서 가져온 사진(예전 가져오기·사진 가져오기): EXIF 정보(촬영 시각·시간대·GPS·GPS 시각·기기)로 시각과 머문 곳을 정하고,
 *   날짜는 저장한 날짜(photo.date)를 그대로 써요 — 앨범과 같은 날에 보여요.
 * - 장소는 사진에 저장한 연결(placeId)이 먼저, 없으면 엔진이 맞춘 담은 장소예요.
 */
import type { LocalDate } from '@/domain/date';
import { type FlowDay, type FlowMove, type FlowPhotoInput, type FlowStop, type FlowTrip, type MoveMode, type TripFlow, UNKNOWN_SPOT, buildPhotoFlow } from '@/domain/photoFlow';
import { haversineKm } from '@/domain/geo';
import type { MatchThresholds } from '@/domain/photoMatch';
import { importOrder, lacksGps, needsPinTime } from '@/domain/photoRoutePin';
import type { PhotoMeta, Trip } from '@/domain/types';
import { moveText, stopTimeText } from '@/features/photoflow/flowEdit';

const NO_STOPS: ReadonlySet<string> = new Set();

/** 추정한 장소가 둘 넘게 섞인 머문 곳 id: 옛 버전은 자동 그리기로 장소를 다시 정해도 예전 묶음 id를 남겨서, 그대로 묶으면 다른 장소가 한 곳이 돼요 */
function mixedStops(photos: readonly PhotoMeta[]): Set<string> {
  const placeOf = new Map<string, string>();
  const mixed = new Set<string>();
  for (const photo of photos) {
    const pin = lacksGps(photo) ? photo.routePin : undefined;
    if (!photo.stopId || !pin?.placeId || pin.source !== 'auto') continue;
    const seen = placeOf.get(photo.stopId);
    if (seen === undefined) placeOf.set(photo.stopId, pin.placeId);
    else if (seen !== pin.placeId) mixed.add(photo.stopId);
  }
  return mixed;
}

/** 저장한 사진 정보 → 엔진 입력. order는 가져온 순서예요 (같은 시각이면 이 순서로 놓아요) */
export function flowInputFromMeta(photo: PhotoMeta, order?: number, mixedStops: ReadonlySet<string> = NO_STOPS): FlowPhotoInput {
  const input: FlowPhotoInput = { id: photo.id };
  if (order !== undefined) input.order = order;
  if (photo.takenAt) input.takenAt = photo.takenAt;
  if (photo.offset) input.offset = photo.offset;
  if (photo.gpsUtc) input.gpsUtc = photo.gpsUtc;
  // EXIF 위치가 없을 때만 쓰는, 직접·자동 그리기로 정한 추정 위치 (EXIF가 생기면 EXIF가 이겨요)
  const pin = lacksGps(photo) ? photo.routePin : undefined;
  if (photo.lat !== undefined && photo.lng !== undefined) {
    input.lat = photo.lat;
    input.lng = photo.lng;
  } else if (pin) {
    if (pin.lat !== undefined && pin.lng !== undefined) {
      input.lat = pin.lat;
      input.lng = pin.lng;
    }
    if (pin.approx || pin.lat === undefined) {
      // 자리만 잡은 곳: 엔진이 장소를 맞추거나 거리를 추정하지 않아요. 좌표 없는 다른 장소가 한 곳으로 합쳐지지 않게 장소를 표시해요
      input.approx = true;
      input.spot = pin.placeId ?? UNKNOWN_SPOT;
    } else {
      // 고른 장소·가까운 사진의 위치: 함께 묶되, 진짜 GPS 사진이 있으면 머문 곳의 자리는 GPS로만 정해요
      input.guess = true;
    }
  }
  // 촬영 시각이 없으면 사진 날짜 + 그린(정한) 시각을 벽시계로 써요
  const pinTime = needsPinTime(photo) && photo.date ? photo.routePin?.time : undefined;
  if (pinTime) {
    input.takenAt = `${photo.date}T${pinTime}:00`;
    input.estimatedTime = true;
  }
  if (photo.device) input.device = photo.device;
  // 직접 고른 위치는 그 사진만의 답이라 예전 묶음에 매이지 않아요. 순서로 그린 사진은 그때 묶음 그대로예요
  const stopId = pin && (pin.source === 'manual' || (photo.stopId && !pin.approx && mixedStops.has(photo.stopId))) ? undefined : photo.stopId;
  if (photo.instant !== undefined && photo.timeSource && photo.timeSource !== 'none') {
    // 흐름으로 저장한 사진: 그때 확인한 그대로
    input.saved = {
      instant: photo.instant,
      timeSource: photo.timeSource,
      ...(photo.localTimezone ? { timezone: photo.localTimezone } : {}),
      ...(photo.date ? { day: photo.date } : {}),
      ...(stopId ? { stopId } : {}),
    };
  } else if (photo.date) {
    // 흐름 밖에서 저장한 사진(예전 가져오기·사진 가져오기): 저장한 날짜를 그대로 지켜요 — 앨범과 사진 동선이 같은 날에 보여요
    input.saved = { day: photo.date, ...(stopId && (pinTime || pin) ? { stopId } : {}) };
  }
  return input;
}

/** 여행 전체 사진 흐름 (다이어리가 날짜를 바꿔도 다시 계산하지 않아요) */
export function diaryFlow(trip: FlowTrip, photos: readonly PhotoMeta[], thresholds: MatchThresholds): TripFlow {
  const order = new Map([...photos].sort(importOrder).map((photo, index) => [photo.id, index]));
  const mixed = mixedStops(photos);
  return buildPhotoFlow(photos.map((photo) => flowInputFromMeta(photo, order.get(photo.id), mixed)), trip, { thresholds });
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
  move?: { text: string; flight: boolean; mode: MoveMode; km: number; minutes: number; /** 한쪽이 도시 좌표로 대신한 곳이라 거리를 몰라요 */ approx?: boolean };
  /** "09:10–09:40", 새벽이면 "다음 날 01:10" */
  time: string;
  name: string;
  placeId?: string;
  /** 담은 장소까지 거리(m), 장소 좌표가 있을 때만 */
  meters?: number;
  lodging: boolean;
  /** 이미 방문 기록이 있는 곳 */
  recorded: boolean;
  /** 위치를 직접·자동으로 그린 사진이 든 곳 (추정) — 직접 그린 사진이 하나라도 있으면 manual */
  drawn?: 'manual' | 'auto';
  /**
   * 고칠 방문 기록 id: 사진에 연결한 기록이거나 같은 장소의 기록일 때만이에요.
   * 시간대만 겹치는 다른 장소 기록은 "기록됨" 표시에만 쓰고 고치기 창으로 열지 않아요(엉뚱한 기록을 열지 않게).
   */
  visitId?: string;
}

export interface RouteDay {
  date: LocalDate;
  stops: RouteStop[];
  /** 날짜에만 둔 사진 (위치 없음 등) */
  dayOnly: number;
}

/** 사진에 저장한 장소 연결 중 가장 많은 것 (여행에 있는 장소만) */
function savedPlace(stop: FlowStop, photos: ReadonlyMap<string, PhotoMeta>, trip: Trip): { id: string; name: string; meters?: number } | undefined {
  const counts = new Map<string, number>();
  for (const id of stop.photoIds) {
    const photo = photos.get(id);
    // 사진에 연결한 장소가 먼저, 없으면 그릴 때 고른 장소 (EXIF 위치가 없을 때만)
    const placeId = photo?.placeId ?? (photo && (photo.lat === undefined || photo.lng === undefined) ? photo.routePin?.placeId : undefined);
    if (placeId) counts.set(placeId, (counts.get(placeId) ?? 0) + 1);
  }
  let best: { id: string; count: number } | undefined;
  for (const [id, count] of counts) if (!best || count > best.count) best = { id, count };
  const place = best ? trip.places.find((item) => item.id === best.id) : undefined;
  if (!place) return undefined;
  // 위치를 짐작한 곳은 거리를 말하지 않아요 (고른 장소 좌표라 늘 0m예요)
  const meters = !stop.approx && !stop.guess && place.lat !== undefined && place.lng !== undefined ? Math.round(haversineKm(stop, { lat: place.lat, lng: place.lng }) * 1000) : undefined;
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
    const place = savedPlace(stop, byId, trip) ?? (stop.place && stop.guess ? { id: stop.place.id, name: stop.place.name } : stop.place);
    const time = stopTimeText(stop, flow);
    const sameDayTimes = !time.startsWith('다음 날') && stop.start <= stop.end;
    // 사진에 연결한 방문 기록이 먼저, 없으면 같은 장소·그 시간대의 기록
    const visitId =
      stop.photoIds.map((id) => byId.get(id)?.visitId).find((id): id is string => !!id && visitIds.has(id)) ?? visits.find((visit) => !!place && visit.placeId === place.id)?.id;
    const recorded = !!visitId || visits.some((visit) => sameDayTimes && !!visit.time && visit.time >= stop.start && visit.time <= stop.end);
    const move: FlowMove | undefined = day.moves.find((item) => item.toStopId === stop.id);
    // 위치나 시각을 그려서(추정해서) 놓은 사진
    const pinned = stop.photoIds.map((id) => byId.get(id)).filter((photo) => !!photo?.routePin && (photo.lat === undefined || photo.lng === undefined || (!photo.takenAt && photo.instant === undefined)));
    const drawn = pinned.length === 0 ? undefined : pinned.some((photo) => photo?.routePin?.source === 'manual') ? 'manual' : 'auto';
    return {
      stop,
      ...(move
        ? { move: { text: moveText(move), flight: move.mode === 'flight', mode: move.mode, km: move.km, minutes: move.minutes, ...(move.approx ? { approx: true } : {}) } }
        : {}),
      time,
      name: place?.name ?? '이름 없는 곳',
      ...(place ? { placeId: place.id } : {}),
      ...(place?.meters !== undefined ? { meters: place.meters } : {}),
      lodging: stop.kind === 'lodging',
      recorded,
      ...(drawn ? { drawn } : {}),
      ...(visitId ? { visitId } : {}),
    };
  });
  return { date, stops, dayOnly: day.dayOnlyPhotoIds.length };
}
