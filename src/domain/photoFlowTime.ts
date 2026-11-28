/**
 * 사진 흐름 — 사진 한 장의 정확한 순간과 촬영한 곳의 현지 날짜·시각 (순수 함수, 기기 시간대와 무관).
 *
 * 근거 순서 (확실한 것부터):
 * 1) exif-offset: EXIF 벽시계 + OffsetTimeOriginal → 순간이 확정돼요.
 * 2) gps-utc: GPS 위성 시각(UTC). 기기 시계가 틀려도 맞아요(기기 보정은 적용하지 않아요).
 *    단, 벽시계 + 찍은 곳 시간대로 읽은 순간과 30분 넘게 다르면 GPS 시각이 오래된 위치 고정 시각일 수 있어서
 *    벽시계 쪽(place-timezone, 보통 신뢰도)을 쓰고 timeConflict 표시를 남겨요.
 * 3) place-timezone: GPS 위치에서 가까운 도시(CITIES, 300km 안)의 시간대, 없으면 가까운 여행지(1000km 안)의 시간대로 벽시계를 읽어요.
 * 4) assumed-trip-tz: 위치도 시간대도 없으면 여행 시간대로 봐요.
 * 5) none: 촬영 시각이 없어요.
 * 현지 날짜·시각은 그 순간을 **찍은 곳의 시간대**로 보여 줘요(여러 시간대 여행).
 */
import { CITIES, findCity } from './countries';
import { type LocalDate, fromEpochDay, isValidTimeZone } from './date';
import { haversineKm } from './geo';
import { instantToZonedWallClock, isValidGpsUtc, normalizeExifDateTime, normalizeExifOffset } from './photoMatch';
import type { FlowPhotoInput, ResolvedPhoto, TimeSource } from './photoFlow';
import type { Destination } from './types';

/** GPS 위치에서 이 거리 안의 도시 시간대를 써요 */
export const PLACE_TZ_CITY_KM = 300;
/** 도시가 없으면 이 거리 안의 여행지 시간대를 써요 */
export const PLACE_TZ_DESTINATION_KM = 1000;
/** GPS 위성 시각과 촬영 시각(벽시계 + 찍은 곳 시간대)이 이보다 많이 다르면 GPS 시각을 믿지 않아요 (오래된 위치 고정 시각일 수 있어요) */
export const GPS_WALL_AGREE_MIN = 30;
/** 두 시각이 어긋난 사진의 머문 곳 근거 문장 */
export const TIME_CONFLICT_REASON = 'GPS 시각과 촬영 시각이 달라 확인이 필요해요.';

const MINUTE = 60_000;
const DAY = 86_400_000;
const BUCKET = 15 * MINUTE;
const pad2 = (n: number) => String(n).padStart(2, '0');

// ───────────────────────── 시간대 계산 (캐시) ─────────────────────────

const offsetCache = new Map<string, number>();
const zoneValid = new Map<string, boolean>();

/** isValidTimeZone은 처음 보는 시간대마다 Intl 객체를 만들어서(느려요) 결과를 기억해요 */
export function knownTimeZone(timeZone: string | undefined): timeZone is string {
  if (!timeZone) return false;
  let valid = zoneValid.get(timeZone);
  if (valid === undefined) {
    valid = isValidTimeZone(timeZone);
    if (zoneValid.size > 500) zoneValid.clear();
    zoneValid.set(timeZone, valid);
  }
  return valid;
}

/**
 * 그 순간 시간대의 UTC 차이(분). 시간대 변경은 언제나 15분 경계(UTC)에서 일어나서 15분 단위로 캐시해요
 * (사진 1,000장도 Intl 호출이 몇십 번이에요).
 */
export function zoneOffsetAt(timeZone: string, epochMs: number): number {
  const bucket = Math.floor(epochMs / BUCKET);
  const key = `${timeZone}|${bucket}`;
  const cached = offsetCache.get(key);
  if (cached !== undefined) return cached;
  const at = bucket * BUCKET;
  const wall = instantToZonedWallClock(at, timeZone);
  const wallMs = Date.UTC(Number(wall.slice(0, 4)), Number(wall.slice(5, 7)) - 1, Number(wall.slice(8, 10)), Number(wall.slice(11, 13)), Number(wall.slice(14, 16)), Number(wall.slice(17, 19)));
  const offset = Math.round((wallMs - at) / MINUTE);
  if (offsetCache.size > 20_000) offsetCache.clear();
  offsetCache.set(key, offset);
  return offset;
}

/** 벽시계(UTC로 읽은 ms)를 시간대의 순간으로. 서머타임 경계는 바뀐 뒤 offset을 따라요. */
export function wallToInstant(wallMs: number, timeZone: string): number {
  const first = wallMs - zoneOffsetAt(timeZone, wallMs) * MINUTE;
  return wallMs - zoneOffsetAt(timeZone, first) * MINUTE;
}

/** 순간을 시간대의 현지 날짜·시각(HH:mm)으로 */
export function zonedParts(epochMs: number, timeZone: string): { date: LocalDate; time: string; minutes: number } {
  const local = epochMs + zoneOffsetAt(timeZone, epochMs) * MINUTE;
  const day = Math.floor(local / DAY);
  const minutes = Math.floor((local - day * DAY) / MINUTE);
  return { date: fromEpochDay(day), time: `${pad2(Math.floor(minutes / 60))}:${pad2(minutes % 60)}`, minutes };
}

function wallMsOf(takenAt: string | undefined): number | undefined {
  const wall = normalizeExifDateTime(takenAt);
  if (!wall) return undefined;
  return Date.UTC(Number(wall.slice(0, 4)), Number(wall.slice(5, 7)) - 1, Number(wall.slice(8, 10)), Number(wall.slice(11, 13)), Number(wall.slice(14, 16)), Number(wall.slice(17, 19)));
}

function offsetMinutesOf(offset: string | undefined): number | undefined {
  const normalized = normalizeExifOffset(offset);
  if (!normalized) return undefined;
  const sign = normalized.startsWith('-') ? -1 : 1;
  return sign * (Number(normalized.slice(1, 3)) * 60 + Number(normalized.slice(4, 6)));
}

// ───────────────────────── 위치 → 시간대 ─────────────────────────

export interface ZoneHint {
  /** 여행 시간대 (없거나 틀리면 undefined) */
  tripTimezone?: string;
  /** 여행지 좌표와 시간대 (도시 사전에서 찾은 것만) */
  destinations: { lat: number; lng: number; timezone: string }[];
}

/** 여행지 목록에서 좌표·시간대를 알 수 있는 것만 */
export function destinationZones(destinations: readonly Destination[] | undefined): ZoneHint['destinations'] {
  const out: ZoneHint['destinations'] = [];
  for (const destination of destinations ?? []) {
    const city = findCity(destination.city);
    const lat = destination.lat ?? city?.lat;
    const lng = destination.lng ?? city?.lng;
    if (!city || lat === undefined || lng === undefined) continue;
    out.push({ lat, lng, timezone: city.timezone });
  }
  return out;
}

/** GPS 위치의 시간대: 300km 안 가장 가까운 도시 → 1000km 안 가장 가까운 여행지 → 모름 */
export function timezoneAt(point: { lat: number; lng: number }, destinations: ZoneHint['destinations']): string | undefined {
  let best: { km: number; tz: string } | undefined;
  for (const city of CITIES) {
    // 위도 3도(약 330km) 넘게 차이 나면 계산하지 않아요
    if (Math.abs(city.lat - point.lat) > 3) continue;
    const km = haversineKm(point, city);
    if (km <= PLACE_TZ_CITY_KM && (!best || km < best.km)) best = { km, tz: city.timezone };
  }
  if (best) return best.tz;
  for (const destination of destinations) {
    const km = haversineKm(point, destination);
    if (km <= PLACE_TZ_DESTINATION_KM && (!best || km < best.km)) best = { km, tz: destination.timezone };
  }
  return best?.tz;
}

/** EXIF offset과 그 순간 offset이 같은 시간대 (여행 → 여행지 순). 없으면 Etc/GMT±h(정시만), 그래도 없으면 undefined */
function zoneForOffset(offsetMinutes: number, instant: number, hint: ZoneHint): string | undefined {
  const candidates = [hint.tripTimezone, ...hint.destinations.map((d) => d.timezone)].filter((tz): tz is string => !!tz);
  for (const tz of candidates) if (zoneOffsetAt(tz, instant) === offsetMinutes) return tz;
  if (offsetMinutes === 0) return 'UTC';
  if (offsetMinutes % 60 === 0 && offsetMinutes >= -720 && offsetMinutes <= 840) {
    const hours = offsetMinutes / 60;
    // Etc/GMT 표기는 부호가 반대예요 (+09:00 = Etc/GMT-9)
    return `Etc/GMT${hours > 0 ? '-' : '+'}${Math.abs(hours)}`;
  }
  return undefined;
}

// ───────────────────────── 한 장 정하기 ─────────────────────────

export interface ResolveOptions {
  hint: ZoneHint;
  /** 위치·시간대가 없을 때 쓸 시간대 (여행 시간대, 여행이 없으면 사진들에서 가장 많은 시간대) */
  assumedTimezone?: string;
  /** 기기별 보정(분) — 벽시계에 더해요 (GPS 위성 시각에는 더하지 않아요) */
  deviceOffsets?: Record<string, number>;
}

const hasGps = (photo: FlowPhotoInput): photo is FlowPhotoInput & { lat: number; lng: number } =>
  typeof photo.lat === 'number' && typeof photo.lng === 'number' && Number.isFinite(photo.lat) && Number.isFinite(photo.lng) && Math.abs(photo.lat) <= 90 && Math.abs(photo.lng) <= 180;

/** 사진 한 장의 순간·현지 시각·근거 */
export function resolvePhotoTime(photo: FlowPhotoInput, options: ResolveOptions): ResolvedPhoto {
  const gps = hasGps(photo);
  const device = typeof photo.device === 'string' && photo.device.trim() ? photo.device.trim() : undefined;
  const base: ResolvedPhoto = { id: photo.id, timeSource: 'none', ...(gps ? { lat: photo.lat, lng: photo.lng } : {}), ...(device ? { device } : {}) };
  const shift = device ? options.deviceOffsets?.[device] : undefined;
  const shiftMs = typeof shift === 'number' && Number.isFinite(shift) ? Math.round(shift) * MINUTE : 0;
  const rawWall = wallMsOf(photo.takenAt);
  const wall = rawWall === undefined ? undefined : rawWall + shiftMs;
  const placeTz = gps ? timezoneAt({ lat: photo.lat as number, lng: photo.lng as number }, options.hint.destinations) : undefined;
  const assumed = knownTimeZone(options.assumedTimezone) ? options.assumedTimezone : undefined;
  const offset = offsetMinutesOf(photo.offset);

  let instant: number | undefined;
  let source: TimeSource = 'none';
  let tz: string | undefined;
  let timeConflict = false;
  const saved = photo.saved;
  if (saved && typeof saved.instant === 'number' && Number.isFinite(saved.instant) && saved.timeSource && saved.timeSource !== 'none') {
    // 흐름으로 저장해 둔 순간·근거 (기기 시계 보정이 이미 들어 있어요: 다시 더하지 않아요)
    instant = saved.instant;
    source = saved.timeSource;
    tz = knownTimeZone(saved.timezone) ? saved.timezone : (placeTz ?? assumed);
  } else if (wall !== undefined && offset !== undefined) {
    instant = wall - offset * MINUTE;
    source = 'exif-offset';
    tz = placeTz ?? zoneForOffset(offset, instant, options.hint) ?? assumed;
  } else if (isValidGpsUtc(photo.gpsUtc)) {
    const gpsInstant = Date.parse(photo.gpsUtc);
    // 벽시계(기기 보정 포함)를 찍은 곳 시간대로 읽은 순간과 비교해요. 크게 다르면 어느 쪽이 맞는지 몰라서 확실하다고 하지 않아요
    const placeInstant = wall !== undefined && placeTz ? wallToInstant(wall, placeTz) : undefined;
    if (placeInstant !== undefined && Math.abs(gpsInstant - placeInstant) > GPS_WALL_AGREE_MIN * MINUTE) {
      instant = placeInstant;
      source = 'place-timezone';
      tz = placeTz;
      timeConflict = true;
    } else {
      instant = gpsInstant;
      source = 'gps-utc';
      tz = placeTz ?? assumed;
    }
  } else if (wall !== undefined && placeTz) {
    instant = wallToInstant(wall, placeTz);
    source = 'place-timezone';
    tz = placeTz;
  } else if (wall !== undefined) {
    tz = assumed ?? 'UTC';
    instant = wallToInstant(wall, tz);
    source = 'assumed-trip-tz';
  }
  if (instant === undefined || !Number.isFinite(instant)) return base;
  const zone = tz ?? 'UTC';
  const { date, time } = zonedParts(instant, zone);
  return { ...base, instant, timeSource: source, local: { date, time, timezone: zone }, ...(timeConflict ? { timeConflict: true } : {}) };
}

/** 사진들에서 가장 많이 나온 현지 시간대 (같으면 이름순). 없으면 undefined */
export function dominantTimezone(photos: readonly ResolvedPhoto[]): string | undefined {
  const counts = new Map<string, number>();
  for (const photo of photos) {
    if (!photo.local || photo.timeSource === 'assumed-trip-tz' || photo.timeSource === 'none') continue;
    counts.set(photo.local.timezone, (counts.get(photo.local.timezone) ?? 0) + 1);
  }
  let best: [string, number] | undefined;
  for (const entry of counts) if (!best || entry[1] > best[1] || (entry[1] === best[1] && entry[0] < best[0])) best = entry;
  return best?.[0];
}
