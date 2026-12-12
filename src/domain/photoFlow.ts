/**
 * 사진으로 여행 흐름 복원 (웹 1차) — 공용 계약(타입)과 엔진 buildPhotoFlow.
 * 원칙: 아무것도 고치지 않고 결과만 돌려줘요. 모르는 것은 지어내지 않고, 확실할 때만 '높음' 신뢰도예요.
 * 순수 함수예요: 입출력·Date.now()가 없고, 같은 입력(순서가 달라도)이면 같은 결과예요.
 *
 * 흐름: ① 사진마다 정확한 순간과 찍은 곳의 현지 시각(photoFlowTime) → ② 기기 시계 어긋남 제안(photoFlowDevices, 저절로 고치지 않아요)
 * → ③ 현지 날짜로 하루 나누기(자정~04시 새벽 사진은 앞 사진과 3시간 안이고 그 밤이 여행 기간 안이면 전날 밤으로) → ④ 여행 기간 밖 빼기
 * → ⑤ 머문 곳 묶기·장소 맞추기(photoFlowStops) → ⑥ 숙소 → ⑦ 이동 → ⑧ 여행이 없으면 기간·여행지 제안.
 */
import { CITIES, type CityEntry } from './countries';
import { type LocalDate, diffDays, formatDuration, formatMonthDay, isValidDate } from './date';
import { haversineKm } from './geo';
import { DEFAULT_MATCH_THRESHOLDS, type MatchThresholds } from './photoMatch';
import { deviceClockHints } from './photoFlowDevices';
import { type DayPhoto, clusterDay, matchStopPlace } from './photoFlowStops';
import { PLACE_TZ_CITY_KM, TIME_CONFLICT_REASON, destinationZones, dominantTimezone, knownTimeZone, resolvePhotoTime } from './photoFlowTime';
import type { PHOTO_TIME_SOURCES, Trip } from './types';

/** 사진의 정확한 순간을 어디서 정했는지 (근거가 확실한 순서) */
export type TimeSource = 'exif-offset' | 'gps-utc' | 'place-timezone' | 'assumed-trip-tz' | 'none';

export interface FlowPhotoInput {
  id: string;
  /** EXIF 벽시계 YYYY-MM-DDTHH:mm:ss */
  takenAt?: string;
  /** EXIF OffsetTimeOriginal ±HH:MM */
  offset?: string;
  /** GPS 위성 시각(UTC) ISO 문자열 */
  gpsUtc?: string;
  lat?: number;
  lng?: number;
  /** 카메라 제조사·모델 (기기별 시계 보정용) */
  device?: string;
  /** 흐름으로 이미 저장한 사진의 결과 (다이어리에서 다시 그릴 때). 있는 칸은 다시 정하지 않고 그대로 써요 */
  saved?: SavedFlowFacts;
  /**
   * 위치를 추정한 사진 (사진에 GPS가 없어 올린 순서·비슷함이나 도시 좌표로 놓았어요).
   * 이런 사진만 든 머문 곳은 장소를 맞추지 않고, 거리·이동 수단도 추정하지 않아요.
   */
  approx?: boolean;
}

/**
 * 저장해 둔 흐름 결과 (PhotoMeta의 instant·timeSource·localTimezone·date·stopId).
 * - instant + timeSource: 저장할 때 정한 순간과 근거 (기기 시계 보정까지 들어 있어요) → 시각을 다시 정하지 않아요.
 * - day: 사용자가 확인한 흐름 날짜 (새벽 사진을 전날 밤으로 묶었는지 등) → 하루 나누기를 다시 하지 않아요.
 * - stopId: 같은 값끼리 한 머문 곳 (나누기·합치기 한 모양 그대로) → 다시 묶지 않아요.
 */
export interface SavedFlowFacts {
  instant?: number;
  timeSource?: TimeSource;
  timezone?: string;
  day?: LocalDate;
  stopId?: string;
}

export interface ResolvedPhoto {
  id: string;
  /** 정확한 순간 (epoch ms). 모르면 없음 */
  instant?: number;
  /** 촬영한 곳의 현지 날짜·시각과 시간대 */
  local?: { date: LocalDate; time: string; timezone: string };
  timeSource: TimeSource;
  lat?: number;
  lng?: number;
  device?: string;
  /** 흐름에서 넣은 날짜 (새벽 사진은 전날 밤일 수 있어요). 여행 기간 밖·시각 없음이면 없음 */
  day?: LocalDate;
  /** 넣은 머문 곳 */
  stopId?: string;
  /** 자정~04시 새벽 사진으로 앞 사진과 이어졌는지 */
  lateNight?: boolean;
  /** GPS 위성 시각과 촬영 시각(벽시계)이 30분 넘게 달라 벽시계 쪽을 썼는지 (확인이 필요해요) */
  timeConflict?: boolean;
}

export type Confidence = 'high' | 'medium' | 'low';

/** 기기 시계가 다른 기기와 어긋나 보일 때의 보정 제안 */
export interface DeviceClockHint {
  device: string;
  /** 이 기기 사진 시각에 더할 분 */
  offsetMinutes: number;
  photoCount: number;
  evidence: string;
}

export interface FlowStop {
  id: string;
  date: LocalDate;
  /** HH:mm (현지) */
  start: string;
  end: string;
  timezone: string;
  lat: number;
  lng: number;
  photoIds: string[];
  /** 대표 사진 (흐름 지도 썸네일) */
  coverPhotoId: string;
  /** 담은 장소와 맞으면 */
  place?: { id: string; name: string; meters: number };
  kind: 'stop' | 'lodging';
  /** 계획과 비교: planned = 계획한 곳, unplanned = 계획 밖, unknown = 계획 없음 */
  plan: 'planned' | 'unplanned' | 'unknown';
  confidence: Confidence;
  /** 사람이 읽는 근거 (예: "GPS와 정확한 시각이 있어요") */
  reasons: string[];
  /** 위치를 추정한 사진만 든 곳 (FlowPhotoInput.approx) — 좌표는 자리만 잡은 값이에요 */
  approx?: boolean;
}

export type MoveMode = 'walk' | 'transit' | 'drive' | 'flight' | 'unknown';

export interface FlowMove {
  fromStopId: string;
  toStopId: string;
  km: number;
  minutes: number;
  /** 거리·시간으로 추정한 수단 (관찰 아님) */
  mode: MoveMode;
  /** 한쪽이 위치를 추정한 곳이라 거리·수단을 몰라요 (mode는 unknown) */
  approx?: boolean;
}

export interface FlowDay {
  date: LocalDate;
  stops: FlowStop[];
  moves: FlowMove[];
  /** 날짜는 알지만 머문 곳에 넣지 못한 사진 (위치 없음 등) */
  dayOnlyPhotoIds: string[];
  /** 계획에 있었는데 사진이 없는 곳 */
  skippedPlaceIds: string[];
}

export interface TripFlow {
  days: FlowDay[];
  /** 여행 기간 밖 */
  outsidePhotoIds: string[];
  /** 촬영 시각을 알 수 없음 */
  noTimePhotoIds: string[];
  /** 자정 넘은 새벽 사진처럼 사용자가 확인해야 할 것 */
  questions: FlowQuestion[];
  deviceHints: DeviceClockHint[];
  /** 여행이 없을 때(사진으로 여행 만들기): 사진에서 제안하는 기간·여행지 */
  suggestedTrip?: { startDate: LocalDate; endDate: LocalDate; timezone: string; destinations: { name: string; countryCode: string; lat: number; lng: number; /** 그 도시 머문 곳의 사진 수 (가장 많은 곳이 주 여행지) */ photos: number }[] };
  resolved: ResolvedPhoto[];
  stats: { total: number; withTime: number; withGps: number; bySource: Record<TimeSource, number> };
}

export type FlowQuestion =
  | { kind: 'late-night'; photoIds: string[]; date: LocalDate; message: string }
  | { kind: 'ambiguous-place'; stopId: string; candidates: { id: string; name: string; meters: number }[]; message: string }
  | { kind: 'device-clock'; device: string; offsetMinutes: number; message: string };

// ───────────────────────── 엔진 ─────────────────────────

/** 저장 스키마(types.ts PHOTO_TIME_SOURCES)와 TimeSource가 같은지 컴파일할 때 확인해요 */
type SameUnion<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
const timeSourcesMatch: SameUnion<TimeSource, (typeof PHOTO_TIME_SOURCES)[number]> = true;
void timeSourcesMatch;

export type FlowTrip = Pick<Trip, 'startDate' | 'endDate' | 'timezone' | 'places' | 'schedule' | 'visits' | 'destinations'>;

export interface PhotoFlowOptions {
  /** 장소 연결 기준 (설정 preferences.photoMatch). 기본 150m·90분 */
  thresholds?: MatchThresholds;
  /** 기기 이름 → 그 기기 사진 벽시계에 더할 분 (사용자가 기기 시계 제안을 받아들였을 때) */
  deviceOffsets?: Record<string, number>;
  /** 자정 넘은 새벽 사진: previous-day = 전날 밤에 붙여요(기본), same-day = 찍은 날짜 그대로 */
  lateNightMode?: 'previous-day' | 'same-day';
}

/** 새벽 사진: 현지 00:00~04:00이고 앞 사진과 3시간 안 */
export const LATE_NIGHT_END_MIN = 4 * 60;
export const LATE_NIGHT_GAP_MIN = 180;
/** 숙소: 밤 마지막 곳과 다음 날 아침 첫 곳이 이 거리 안 */
export const LODGING_M = 300;
/** 이 시간을 넘는 이동은 수단을 추정하지 않아요 (비행기 제외) */
export const MOVE_LONG_GAP_MIN = 360;
/** 위치를 추정한 머문 곳의 근거 */
export const APPROX_REASON = '사진에 위치 정보가 없어 올린 순서와 비슷한 사진끼리 묶어 자리를 잡았어요.';

const MINUTE = 60_000;
const SOURCES: readonly TimeSource[] = ['exif-offset', 'gps-utc', 'place-timezone', 'assumed-trip-tz', 'none'];
const STRONG: ReadonlySet<TimeSource> = new Set(['exif-offset', 'gps-utc']);
const round1 = (n: number) => Math.round(n * 10) / 10;
const round5 = (n: number) => Math.round(n * 1e5) / 1e5;
const minutesOfTime = (time: string) => Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));

/** 거리·시간으로 이동 수단 추정 (관찰 아님). 시간은 실제 사진 순간 차이만 써요. */
export function moveMode(km: number, minutes: number): MoveMode {
  if (km > 500) return 'flight';
  if (minutes <= 0) return 'unknown';
  const speed = km / (minutes / 60);
  // 100km도 안 되는데 시속 250km를 넘으면 GPS 오류일 가능성이 커서 비행기로 보지 않아요
  if (speed >= 250 && km >= 100) return 'flight';
  if (minutes > MOVE_LONG_GAP_MIN) return 'unknown';
  if (speed < 6) return 'walk';
  if (speed < 40) return km > 2 ? 'transit' : 'unknown';
  if (speed < 120) return 'drive';
  return 'unknown';
}

function fnv(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i += 1) hash = Math.imul(hash ^ text.charCodeAt(i), 16777619);
  return (hash >>> 0).toString(36);
}

/** 나눈 머문 곳 id: `<원래 id>~<나눈 사진 id>`, 80자(저장 id 한도)를 넘으면 짧은 지문으로 (같은 입력이면 같은 id) */
export function splitStopId(parentId: string, photoId: string): string {
  const raw = `${parentId}~${photoId}`;
  return raw.length <= 80 ? raw : `stop-s${fnv(raw)}`;
}

/** 머문 곳 id: 첫 사진 id에서 정해져요 (다시 계산해도 같아요, 80자 안) */
function stopIdFor(firstPhotoId: string, used: Set<string>): string {
  const base = `stop-${firstPhotoId}`.length <= 72 ? `stop-${firstPhotoId}` : `stop-${fnv(firstPhotoId)}`;
  let id = base;
  for (let n = 2; used.has(id); n += 1) id = `${base}-${n}`;
  used.add(id);
  return id;
}

function nearestCity(point: { lat: number; lng: number }): CityEntry | undefined {
  let best: { km: number; city: CityEntry } | undefined;
  for (const city of CITIES) {
    if (Math.abs(city.lat - point.lat) > 3) continue;
    const km = haversineKm(point, city);
    if (km <= PLACE_TZ_CITY_KM && (!best || km < best.km)) best = { km, city };
  }
  return best?.city;
}

function timeReason(sources: readonly TimeSource[]): string {
  if (sources.every((source) => STRONG.has(source))) return 'GPS 위치와 정확한 촬영 시각(시간대 포함)이 있어요.';
  if (sources.includes('assumed-trip-tz')) return 'GPS 위치는 있지만 시간대 정보가 없어 여행 시간대로 봤어요.';
  return 'GPS 위치는 있지만 시간대는 찍은 곳(가까운 도시)으로 추정했어요.';
}

interface StopTimes {
  first: number;
  last: number;
}

/**
 * 사진들로 여행 흐름을 복원해요. 아무것도 저장하거나 고치지 않아요.
 * trip이 없으면(사진으로 여행 만들기) 기간 밖 사진 없이 모든 사진으로 흐름을 만들고 suggestedTrip을 제안해요.
 */
export function buildPhotoFlow(photos: FlowPhotoInput[], trip: FlowTrip | null, options: PhotoFlowOptions = {}): TripFlow {
  const thresholds = options.thresholds ?? DEFAULT_MATCH_THRESHOLDS;
  const lateMode = options.lateNightMode ?? 'previous-day';
  const tripTimezone = trip && knownTimeZone(trip.timezone) ? trip.timezone : undefined;
  const hint = { tripTimezone, destinations: destinationZones(trip?.destinations) };

  // 같은 id는 처음 것만
  const seen = new Set<string>();
  const inputs = photos.filter((photo) => photo && typeof photo.id === 'string' && !seen.has(photo.id) && !!seen.add(photo.id));

  // ① 순간·현지 시각. 여행 시간대가 없으면 확실한 사진들에서 가장 많은 시간대를 가정 시간대로 써요.
  let resolved = inputs.map((photo) => resolvePhotoTime(photo, { hint, assumedTimezone: tripTimezone, deviceOffsets: options.deviceOffsets }));
  if (!tripTimezone) {
    const dominant = dominantTimezone(resolved);
    if (dominant) resolved = inputs.map((photo) => resolvePhotoTime(photo, { hint, assumedTimezone: dominant, deviceOffsets: options.deviceOffsets }));
  }
  resolved.sort((a, b) => (a.instant ?? Infinity) - (b.instant ?? Infinity) || a.id.localeCompare(b.id));

  // ② 기기 시계 (제안만)
  const deviceHints = deviceClockHints(resolved);
  const questions: FlowQuestion[] = [];

  // ③ 하루 나누기
  const timed = resolved.filter((photo): photo is DayPhoto => photo.instant !== undefined && !!photo.local);
  const dayOf = new Map<string, LocalDate>();
  const lateNights = new Map<LocalDate, string[]>();
  let prev: DayPhoto | undefined;
  /** 앞 사진이 속한 밤(새벽 사진이면 이어진 밤, 아니면 찍은 날짜) */
  let prevNight: LocalDate | undefined;
  const savedDay = new Map<string, LocalDate>();
  for (const photo of inputs) if (photo.saved?.day && isValidDate(photo.saved.day)) savedDay.set(photo.id, photo.saved.day);
  for (const photo of timed) {
    // 저장해 둔 날짜는 사용자가 확인한 것이라 그대로 (질문하지 않아요). 찍은 날보다 앞이면 전날 밤에서 이어진 새벽이에요
    const fixed = savedDay.get(photo.id);
    if (fixed) {
      dayOf.set(photo.id, fixed);
      if (fixed < photo.local.date) photo.lateNight = true;
      prev = photo;
      prevNight = fixed;
      continue;
    }
    const minutes = minutesOfTime(photo.local.time);
    // 전날 밤이 여행 기간 밖이면(출발 전날 공항 등) 붙이지 않아요 — 첫날 새벽 사진이 여행 밖으로 빠지지 않게
    const nightInTrip = !trip || (!!prevNight && prevNight >= trip.startDate && prevNight <= trip.endDate);
    const late: boolean =
      !!prev && !!prevNight && nightInTrip && minutes < LATE_NIGHT_END_MIN && photo.instant - prev.instant < LATE_NIGHT_GAP_MIN * MINUTE && prevNight < photo.local.date;
    const night = late ? (prevNight as LocalDate) : undefined;
    dayOf.set(photo.id, night && lateMode === 'previous-day' ? night : photo.local.date);
    if (night) {
      const list = lateNights.get(night) ?? [];
      list.push(photo.id);
      lateNights.set(night, list);
      photo.lateNight = true;
    }
    prev = photo;
    prevNight = night ?? photo.local.date;
  }
  for (const [night, ids] of lateNights) {
    const choice = lateMode === 'previous-day' ? '전날 밤으로 묶었어요. 찍은 날짜로 옮길 수도 있어요.' : '찍은 날짜에 두었어요. 전날 밤으로 묶을 수도 있어요.';
    questions.push({ kind: 'late-night', photoIds: ids, date: night, message: `${formatMonthDay(night)} 밤에서 이어진 새벽 사진 ${ids.length}장이에요. ${choice}` });
  }

  // ④ 여행 기간
  const outsidePhotoIds: string[] = [];
  const byDay = new Map<LocalDate, DayPhoto[]>();
  for (const photo of timed) {
    const day = dayOf.get(photo.id) as LocalDate;
    if (trip && (day < trip.startDate || day > trip.endDate)) {
      outsidePhotoIds.push(photo.id);
      continue;
    }
    photo.day = day;
    const list = byDay.get(day) ?? [];
    list.push(photo);
    byDay.set(day, list);
  }

  // ⑤ 머문 곳
  const hasPlan = !!trip && (trip.places.length > 0 || trip.schedule.length > 0);
  const lodgingPlaceIds = new Set((trip?.places ?? []).filter((place) => place.category === '숙소').map((place) => place.id));
  const usedIds = new Set<string>();
  const times = new Map<string, StopTimes>();
  const stopPhotos = new Map<string, DayPhoto[]>();
  const days: FlowDay[] = [];
  const savedStop = new Map<string, string>();
  for (const photo of inputs) if (photo.saved?.stopId) savedStop.set(photo.id, photo.saved.stopId);
  const approxIds = new Set(inputs.filter((photo) => photo.approx).map((photo) => photo.id));
  for (const date of [...byDay.keys()].sort()) {
    const dayPhotos = byDay.get(date) as DayPhoto[];
    const { clusters, dayOnly, radius, keptIds } = clusterWithSaved(dayPhotos, savedStop);
    const stops: FlowStop[] = [];
    const seenPlaces = new Set<string>();
    for (const cluster of clusters) {
      const first = cluster.photos[0] as DayPhoto;
      const last = cluster.photos.at(-1) as DayPhoto;
      const id = stopIdFor(first.id, usedIds);
      const photoIds = cluster.photos.map((photo) => photo.id);
      const located = cluster.photos.filter((photo) => !cluster.inferredIds.includes(photo.id));
      const sources = located.map((photo) => photo.timeSource);
      const kept = keptIds.has(first.id);
      const reasons = [timeReason(sources), kept ? `흐름에서 확인해 저장한 머문 곳이에요 (사진 ${photoIds.length}장).` : `사진 ${photoIds.length}장이 반경 ${radius}m 안에 모여 있어요.`];
      if (located.some((photo) => photo.timeConflict)) reasons.push(TIME_CONFLICT_REASON);
      if (cluster.jitterIds.length) reasons.push(`위치가 잠깐 튄 사진 ${cluster.jitterIds.length}장을 같은 곳으로 봤어요.`);
      if (cluster.inferredIds.length) reasons.push(`위치 없는 사진 ${cluster.inferredIds.length}장은 앞뒤 사진이 이곳이라 함께 넣었어요.`);
      const start = first.local.time;
      const end = last.local.time;
      const approx = cluster.photos.every((photo) => approxIds.has(photo.id));
      if (approx) {
        // 위치를 추정한 곳: 자리만 잡은 좌표라 장소를 맞추지 않아요
        stops.push({
          id,
          date,
          start,
          end,
          timezone: first.local.timezone,
          lat: round5(cluster.center.lat),
          lng: round5(cluster.center.lng),
          photoIds,
          coverPhotoId: photoIds[Math.floor((photoIds.length - 1) / 2)] as string,
          kind: 'stop',
          plan: 'unknown',
          confidence: 'low',
          reasons: [APPROX_REASON],
          approx: true,
        });
        times.set(id, { first: first.instant, last: last.instant });
        stopPhotos.set(id, cluster.photos);
        for (const photo of cluster.photos) photo.stopId = id;
        continue;
      }
      const match = matchStopPlace(cluster.center, date, start, end, trip, thresholds);
      let place: FlowStop['place'];
      let plan: FlowStop['plan'] = hasPlan ? 'unplanned' : 'unknown';
      if (match.status === 'matched') {
        place = match.place;
        plan = 'planned';
        seenPlaces.add(place.id);
        reasons.push(match.byTime ? `가까운 담은 장소 중 ${place.name}만 일정 시각과 맞아요 (${place.meters}m).` : `${place.name}에서 ${place.meters}m 떨어져 있어요.`);
      } else if (match.status === 'ambiguous') {
        plan = 'planned';
        for (const candidate of match.candidates) seenPlaces.add(candidate.id);
        reasons.push(`가까운 담은 장소가 ${match.candidates.length}곳이라 어느 곳인지 정하지 않았어요.`);
        questions.push({
          kind: 'ambiguous-place',
          stopId: id,
          candidates: match.candidates,
          message: `${formatMonthDay(date)} ${start} 머문 곳 가까이에 담은 장소가 ${match.candidates.length}곳 있어요(${match.candidates.map((c) => c.name).join(', ')}). 어느 곳인지 골라 주세요.`,
        });
      } else if (hasPlan) {
        reasons.push(`${thresholds.distanceMeters}m 안에 담은 장소가 없어 계획 밖으로 봤어요.`);
      }
      const isLodgingPlace = !!place && lodgingPlaceIds.has(place.id);
      if (isLodgingPlace) reasons.push('담은 숙소와 맞아요.');
      const zones = new Map<string, number>();
      for (const photo of cluster.photos) zones.set(photo.local.timezone, (zones.get(photo.local.timezone) ?? 0) + 1);
      const timezone = [...zones].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? first.local.timezone;
      stops.push({
        id,
        date,
        start,
        end,
        timezone,
        lat: round5(cluster.center.lat),
        lng: round5(cluster.center.lng),
        photoIds,
        coverPhotoId: photoIds[Math.floor((photoIds.length - 1) / 2)] as string,
        ...(place ? { place } : {}),
        kind: isLodgingPlace ? 'lodging' : 'stop',
        plan,
        confidence: sources.every((source) => STRONG.has(source)) ? 'high' : 'medium',
        reasons,
      });
      times.set(id, { first: first.instant, last: last.instant });
      stopPhotos.set(id, cluster.photos);
      for (const photo of cluster.photos) photo.stopId = id;
    }
    const skippedPlaceIds: string[] = [];
    if (trip) {
      const planned = trip.schedule.filter((item) => item.date === date).sort((a, b) => a.start.localeCompare(b.start) || a.id.localeCompare(b.id));
      for (const item of planned) if (!seenPlaces.has(item.placeId) && !skippedPlaceIds.includes(item.placeId)) skippedPlaceIds.push(item.placeId);
    }
    days.push({ date, stops, moves: [], dayOnlyPhotoIds: dayOnly, skippedPlaceIds });
  }

  // ⑥ 숙소: 밤 마지막 곳 ↔ 다음 날 아침 첫 곳
  const LODGING_REASON = `밤 마지막 사진과 다음 날 아침 첫 사진이 ${LODGING_M}m 안이라 숙소로 보여요.`;
  for (let i = 1; i < days.length; i += 1) {
    const before = days[i - 1] as FlowDay;
    const after = days[i] as FlowDay;
    if (diffDays(before.date, after.date) !== 1) continue;
    const night = before.stops.at(-1);
    const morning = after.stops[0];
    if (!night || !morning || night.approx || morning.approx || haversineKm(night, morning) * 1000 > LODGING_M) continue;
    for (const stop of [night, morning]) {
      stop.kind = 'lodging';
      if (!stop.reasons.includes(LODGING_REASON)) stop.reasons.push(LODGING_REASON);
    }
  }

  // ⑦ 이동 (날짜를 넘어서도 이어요, 도착한 날에 넣어요)
  const ordered = days.flatMap((day) => day.stops.map((stop) => ({ stop, day })));
  for (let i = 1; i < ordered.length; i += 1) {
    const from = (ordered[i - 1] as { stop: FlowStop }).stop;
    const { stop: to, day } = ordered[i] as { stop: FlowStop; day: FlowDay };
    const km = round1(haversineKm(from, to));
    const minutes = Math.max(0, Math.round(((times.get(to.id) as StopTimes).first - (times.get(from.id) as StopTimes).last) / MINUTE));
    if (from.approx || to.approx) day.moves.push({ fromStopId: from.id, toStopId: to.id, km, minutes, mode: 'unknown', approx: true });
    else day.moves.push({ fromStopId: from.id, toStopId: to.id, km, minutes, mode: moveMode(km, minutes) });
  }

  // 기기 시계 질문
  for (const hintItem of deviceHints) {
    const amount = formatDuration(Math.abs(hintItem.offsetMinutes));
    const fix = hintItem.offsetMinutes < 0 ? `${amount} 앞당겨요` : `${amount} 늦춰요`;
    questions.push({
      kind: 'device-clock',
      device: hintItem.device,
      offsetMinutes: hintItem.offsetMinutes,
      message: `${hintItem.device} 시계가 다른 기기와 약 ${amount} 어긋나 보여요. 맞추면 이 기기 사진 ${hintItem.photoCount}장의 시각을 ${fix}.`,
    });
  }

  // ⑧ 여행 제안
  const suggestedTrip = trip ? undefined : suggestTrip(days, stopPhotos, resolved);

  const bySource = Object.fromEntries(SOURCES.map((source) => [source, 0])) as Record<TimeSource, number>;
  for (const photo of resolved) bySource[photo.timeSource] += 1;
  return {
    days,
    outsidePhotoIds,
    noTimePhotoIds: resolved.filter((photo) => photo.instant === undefined).map((photo) => photo.id),
    questions,
    deviceHints,
    ...(suggestedTrip ? { suggestedTrip } : {}),
    resolved,
    stats: { total: resolved.length, withTime: timed.length, withGps: resolved.filter((photo) => photo.lat !== undefined).length, bySource },
  };
}

/**
 * 하루 사진 묶기: 저장해 둔 머문 곳(saved.stopId가 같은 사진)은 그 모양 그대로 두고, 나머지만 clusterDay로 묶어요.
 * 위치 있는 사진이 하나도 없는 저장 묶음은 날짜에만 둬요. 묶음은 첫 사진 순간 순서예요.
 */
function clusterWithSaved(photos: readonly DayPhoto[], savedStop: ReadonlyMap<string, string>): ReturnType<typeof clusterDay> & { keptIds: Set<string> } {
  const groups = new Map<string, DayPhoto[]>();
  const free: DayPhoto[] = [];
  for (const photo of photos) {
    const key = savedStop.get(photo.id);
    if (!key) {
      free.push(photo);
      continue;
    }
    const list = groups.get(key) ?? [];
    list.push(photo);
    groups.set(key, list);
  }
  const keptIds = new Set<string>();
  if (groups.size === 0) return { ...clusterDay(photos), keptIds };
  const { clusters, dayOnly, radius } = clusterDay(free);
  for (const group of groups.values()) {
    const points = group.flatMap((photo) => (typeof photo.lat === 'number' && typeof photo.lng === 'number' ? [{ lat: photo.lat, lng: photo.lng }] : []));
    if (points.length === 0) {
      dayOnly.push(...group.map((photo) => photo.id));
      continue;
    }
    const center = { lat: points.reduce((sum, point) => sum + point.lat, 0) / points.length, lng: points.reduce((sum, point) => sum + point.lng, 0) / points.length };
    const inferredIds = group.filter((photo) => typeof photo.lat !== 'number' || typeof photo.lng !== 'number').map((photo) => photo.id);
    clusters.push({ photos: group, points, jitterIds: [], inferredIds, center });
    keptIds.add((group[0] as DayPhoto).id);
  }
  const firstOf = (cluster: (typeof clusters)[number]) => cluster.photos[0] as DayPhoto;
  clusters.sort((a, b) => firstOf(a).instant - firstOf(b).instant || firstOf(a).id.localeCompare(firstOf(b).id));
  return { clusters, dayOnly, radius, keptIds };
}

/**
 * 여행이 없을 때 사진에서 기간·시간대·여행지를 제안해요 (간단한 규칙).
 * - 기간: 흐름에 들어간 첫날~마지막 날 (집에서 찍은 날도 포함돼요).
 * - 여행지: 머문 곳마다 300km 안 가장 가까운 도시(CITIES), 나온 순서대로 중복 없이 최대 12곳. 사전에 없는 곳은 빠져요.
 * - 집 같은 곳: 같은 도시가 **맨 처음과 맨 끝에만** 나오고 사이에 다른 도시가 있으면 집(출발지)으로 보고 빼요.
 * - 시간대: 집을 뺀 머문 곳 사진에서 가장 많은 현지 시간대.
 * - 여행지마다 사진 수(photos)를 함께 줘요: 화면이 주 여행지가 아닌 첫 도시를 "출발지일 수 있어요"로 알려요.
 */
function suggestTrip(days: readonly FlowDay[], stopPhotos: ReadonlyMap<string, DayPhoto[]>, resolved: readonly ResolvedPhoto[]): TripFlow['suggestedTrip'] {
  // 위치를 추정한 곳만 있는 날은 기간·여행지 제안에 넣지 않아요
  const real = days.filter((day) => day.stops.some((stop) => !stop.approx));
  const first = real[0];
  const last = real.at(-1);
  if (!first || !last) return undefined;
  const stops = real.flatMap((day) => day.stops).filter((stop) => !stop.approx);
  const cities = stops.map((stop) => nearestCity(stop));
  const runs: { city: CityEntry | undefined; stopIds: string[] }[] = [];
  stops.forEach((stop, index) => {
    const city = cities[index];
    const tail = runs.at(-1);
    if (tail && tail.city === city) tail.stopIds.push(stop.id);
    else runs.push({ city, stopIds: [stop.id] });
  });
  const known = runs.filter((run) => run.city);
  const home = known.length >= 3 && known[0]?.city === known.at(-1)?.city && known.slice(1, -1).every((run) => run.city !== known[0]?.city) ? known[0]?.city : undefined;
  const destinations: NonNullable<TripFlow['suggestedTrip']>['destinations'] = [];
  const photoCount = (run: (typeof runs)[number]) => run.stopIds.reduce((sum, stopId) => sum + (stopPhotos.get(stopId)?.length ?? 0), 0);
  for (const run of known) {
    const city = run.city as CityEntry;
    if (city === home) continue;
    const seenCity = destinations.find((d) => d.name === city.ko);
    if (seenCity) seenCity.photos += photoCount(run);
    else if (destinations.length < 12) destinations.push({ name: city.ko, countryCode: city.countryCode, lat: city.lat, lng: city.lng, photos: photoCount(run) });
  }
  const zoneCounts = new Map<string, number>();
  for (const run of runs) {
    if (home && run.city === home) continue;
    for (const stopId of run.stopIds) for (const photo of stopPhotos.get(stopId) ?? []) zoneCounts.set(photo.local.timezone, (zoneCounts.get(photo.local.timezone) ?? 0) + 1);
  }
  const zone = [...zoneCounts].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))[0]?.[0] ?? dominantTimezone(resolved) ?? resolved.find((photo) => photo.local)?.local?.timezone ?? 'UTC';
  return { startDate: first.date, endDate: last.date, timezone: zone, destinations };
}
