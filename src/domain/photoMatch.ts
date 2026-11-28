/**
 * 가져온 사진이 여행의 어느 날·어느 곳에 속하는지 정하는 순수 함수.
 *
 * 규칙 (LEGACY_SPEC §3.7을 다듬은 것):
 * - 날짜는 **여행지 현지 날짜**로 정해요.
 *   - EXIF에 UTC offset이 있으면 그 순간을 여행 시간대로 바꿔요 (Intl, DST 반영).
 *   - offset이 없으면 벽시계 시각을 여행지 현지 시각으로 보고 `assumedLocal: true`로 알려요.
 *     기기 시간대나 파일 수정일로 추측하지 않아요.
 * - 여행 기간 밖이면 `outside-trip` (사용자가 직접 붙일 수는 있어요).
 * - 장소 연결 (PRD §10-6, AC-ID3-5: 자동은 "UTC 확정 + GPS + 단일 후보"일 때만):
 *   1) 사진 GPS가 기준 거리 안에 있는 담은 장소가 정확히 하나
 *      (여러 곳이면 그중 시간까지 맞는 곳이 정확히 하나) →
 *      촬영 시각에 offset이 있으면(UTC 확정) `matched`(자동 연결), 없으면 `suggested`(한 번 눌러 확인)
 *   2) 아니면 촬영 시각이 기준 시간 안에 드는 그날 일정·방문 기록이 정확히 하나 → `suggested` (위치로 확인되지 않았어요)
 *   3) 후보가 여럿 → `ambiguous` (자동으로 고르지 않아요)
 *   4) 없으면 날짜에만 담아요 (`day-only`)
 * - 예정 일정의 시간은 절대 바꾸지 않아요. 이 모듈은 아무것도 고치지 않고 결과만 돌려줘요.
 */
import { type LocalDate, type LocalTime, isValidDate, isValidTimeZone, timeToMinutes } from './date';
import { haversineKm } from './geo';
import type { Place, ScheduleItem, Trip, Visit } from './types';

// ───────────────────────── 입력 ─────────────────────────

export interface PhotoFacts {
  /** EXIF 촬영 시각 그대로의 벽시계 값 `YYYY-MM-DDTHH:mm:ss` */
  takenAt?: string;
  /** EXIF OffsetTimeOriginal (`+09:00`) */
  offset?: string;
  lat?: number;
  lng?: number;
  /** GPSDateStamp + GPSTimeStamp: 위성 시각(UTC) `YYYY-MM-DDTHH:mm:ssZ`. 사진 흐름에서 offset이 없을 때 정확한 순간으로 써요. */
  gpsUtc?: string;
  /** EXIF Make + Model (예: `Apple iPhone 15`). 기기별 시계 보정 제안에 써요. 최대 60자. */
  device?: string;
}

export type MatchTrip = Pick<Trip, 'startDate' | 'endDate' | 'timezone' | 'places' | 'schedule' | 'visits'>;

export interface MatchThresholds {
  /** GPS 거리 기준 (m) */
  distanceMeters: number;
  /** 시각 기준 (분) */
  minutes: number;
}

/** 원본 설정 기본값: 150m · 90분 */
export const DEFAULT_MATCH_THRESHOLDS: MatchThresholds = { distanceMeters: 150, minutes: 90 };

/**
 * 설정(preferences.photoMatch)을 연결 기준으로. 값이 없거나 숫자가 아니면 기본값, 범위 밖이면 범위 안으로 맞춰요
 * (원본 B15: 빈 칸 → NaN이 저장돼 전체 상태를 못 읽던 문제).
 */
export function thresholdsFromPreferences(prefs: { distanceM?: unknown; minutes?: unknown } | undefined): MatchThresholds {
  const pick = (value: unknown, min: number, max: number, fallback: number) =>
    typeof value === 'number' && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;
  return {
    distanceMeters: pick(prefs?.distanceM, 10, 2000, DEFAULT_MATCH_THRESHOLDS.distanceMeters),
    minutes: pick(prefs?.minutes, 1, 720, DEFAULT_MATCH_THRESHOLDS.minutes),
  };
}

// ───────────────────────── 출력 ─────────────────────────

/** 사진을 붙일 수 있는 곳 하나. 같은 장소의 일정·방문 기록은 하나로 묶어요. */
export interface MatchCandidate {
  /** 화면 key (placeId 또는 visit/일정 id) */
  key: string;
  label: string;
  placeId?: string;
  visitId?: string;
  scheduleItemId?: string;
  /** 그날 일정 시작 또는 방문 시각 */
  time?: LocalTime;
  /** 사진 GPS와의 거리(m), 알 수 있을 때만 */
  distanceMeters?: number;
  /** 촬영 시각과의 차이(분), 알 수 있을 때만 */
  minutesApart?: number;
}

export interface LocalMoment {
  date: LocalDate;
  time: LocalTime;
  /** offset이 없어 벽시계 시각을 여행지 현지 시각으로 본 경우 */
  assumedLocal: boolean;
}

export type PhotoMatch =
  | { status: 'no-time'; reason: string }
  | { status: 'outside-trip'; moment: LocalMoment; reason: string }
  /** 자동 연결: UTC 확정 시각 + GPS + 단일 후보 */
  | { status: 'matched'; moment: LocalMoment; by: 'gps' | 'time'; target: MatchCandidate; reason: string }
  /** 맞는 곳은 하나지만 확신할 수 없어요(시각만 맞음 또는 시간대 정보 없음) — 사용자가 한 번 눌러 확인해요 */
  | { status: 'suggested'; moment: LocalMoment; by: 'gps' | 'time'; target: MatchCandidate; reason: string }
  | { status: 'ambiguous'; moment: LocalMoment; by: 'gps' | 'time'; candidates: MatchCandidate[]; reason: string }
  | { status: 'day-only'; moment: LocalMoment; reason: string };

// ───────────────────────── EXIF 값 다듬기 ─────────────────────────

const WALL_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})$/;
const EXIF_RE = /^(\d{4})[:-](\d{2})[:-](\d{2})[ T](\d{2}):(\d{2})(?::(\d{2}))?/;
const OFFSET_RE = /^([+-])(\d{2}):?(\d{2})$/;

const pad2 = (n: number) => String(n).padStart(2, '0');

/**
 * EXIF DateTimeOriginal(`2026:11:22 09:41:05`)을 `2026-11-22T09:41:05`로.
 * 형식이 틀리거나 0000:00:00 같은 빈 값이면 undefined.
 */
export function normalizeExifDateTime(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const match = EXIF_RE.exec(raw.trim());
  if (!match) return undefined;
  const value = `${match[1]}-${match[2]}-${match[3]}T${match[4]}:${match[5]}:${match[6] ?? '00'}`;
  return parseWallClock(value) ? value : undefined;
}

/** `+09:00`, `-0500`, `Z` → 정규화된 `±HH:MM`. 14시간을 넘거나 틀리면 undefined. */
export function normalizeExifOffset(raw: unknown): string | undefined {
  if (typeof raw !== 'string') return undefined;
  const text = raw.trim();
  if (text === 'Z') return '+00:00';
  const minutes = offsetToMinutes(text);
  if (minutes === undefined) return undefined;
  const sign = minutes < 0 ? '-' : '+';
  const abs = Math.abs(minutes);
  return `${sign}${pad2(Math.floor(abs / 60))}:${pad2(abs % 60)}`;
}

const GPS_DATE_RE = /^(\d{4})[:-](\d{2})[:-](\d{2})$/;
const GPS_TIME_RE = /^(\d{1,2}):(\d{1,2}):(\d{1,2}(?:\.\d+)?)$/;
const GPS_UTC_RE = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2}):(\d{2})Z$/;

/**
 * EXIF GPSDateStamp(`2026:11:22`) + GPSTimeStamp(`[9, 41, 5]` 또는 `09:41:05`)를 `2026-11-22T09:41:05Z`로.
 * 둘 중 하나라도 없거나 형식이 틀리면 undefined (초의 소수점은 버려요).
 */
export function normalizeGpsUtc(dateStamp: unknown, timeStamp: unknown): string | undefined {
  if (typeof dateStamp !== 'string') return undefined;
  const date = GPS_DATE_RE.exec(dateStamp.trim());
  if (!date) return undefined;
  let parts: unknown[] | undefined;
  if (Array.isArray(timeStamp)) parts = timeStamp;
  else if (typeof timeStamp === 'string') {
    const match = GPS_TIME_RE.exec(timeStamp.trim());
    parts = match ? match.slice(1).map(Number) : undefined;
  }
  if (!parts || parts.length !== 3 || !parts.every((n) => typeof n === 'number' && Number.isFinite(n) && n >= 0)) return undefined;
  const [h, mi, s] = (parts as number[]).map((n) => Math.floor(n)) as [number, number, number];
  if (h > 23 || mi > 59 || s > 59) return undefined;
  const value = `${date[1]}-${date[2]}-${date[3]}T${pad2(h)}:${pad2(mi)}:${pad2(s)}Z`;
  return isValidGpsUtc(value) ? value : undefined;
}

/** `YYYY-MM-DDTHH:mm:ssZ` 형식이고 실제로 있는 날짜·시각인지 */
export function isValidGpsUtc(value: unknown): value is string {
  if (typeof value !== 'string') return false;
  const match = GPS_UTC_RE.exec(value);
  if (!match) return false;
  return !!parseWallClock(value.slice(0, 19));
}

/** EXIF Make·Model을 기기 이름 하나로 (`Canon` + `Canon EOS R6` → `Canon EOS R6`). 비어 있으면 undefined, 최대 60자. */
export function normalizeDevice(make: unknown, model: unknown): string | undefined {
  // 제어 문자(Cc)는 띄어쓰기로, 보이지 않는 서식 문자(Cf: 방향 바꾸기·폭 없는 공백 등)는 지워요 — 화면에 보이는 이름이 속지 않게
  const clean = (value: unknown) => (typeof value === 'string' ? value.replace(/\p{Cf}/gu, '').replace(/\p{Cc}/gu, ' ').replace(/\s+/g, ' ').trim() : '');
  const brand = clean(make);
  const name = clean(model);
  const joined = !name ? brand : !brand || name.toLowerCase().startsWith(brand.toLowerCase()) ? name : `${brand} ${name}`;
  const value = joined.slice(0, 60).trim();
  return value || undefined;
}

interface WallClock {
  y: number;
  mo: number;
  d: number;
  h: number;
  mi: number;
  s: number;
}

function parseWallClock(value: string): WallClock | undefined {
  const match = WALL_RE.exec(value);
  if (!match) return undefined;
  const [y, mo, d, h, mi, s] = match.slice(1).map(Number) as [number, number, number, number, number, number];
  if (y < 1900 || y > 2999) return undefined;
  if (!isValidDate(`${match[1]}-${match[2]}-${match[3]}`)) return undefined;
  if (h > 23 || mi > 59 || s > 59) return undefined;
  return { y, mo, d, h, mi, s };
}

function offsetToMinutes(offset: string): number | undefined {
  const match = OFFSET_RE.exec(offset);
  if (!match) return undefined;
  const hours = Number(match[2]);
  const minutes = Number(match[3]);
  if (hours > 14 || minutes > 59 || (hours === 14 && minutes > 0)) return undefined;
  const total = hours * 60 + minutes;
  return match[1] === '-' ? -total : total;
}

// ───────────────────────── 시간대 변환 ─────────────────────────

const zoneFormatters = new Map<string, Intl.DateTimeFormat>();

function formatterFor(timeZone: string): Intl.DateTimeFormat {
  let formatter = zoneFormatters.get(timeZone);
  if (!formatter) {
    formatter = new Intl.DateTimeFormat('en-CA', {
      timeZone,
      hourCycle: 'h23',
      year: 'numeric',
      month: '2-digit',
      day: '2-digit',
      hour: '2-digit',
      minute: '2-digit',
      second: '2-digit',
    });
    zoneFormatters.set(timeZone, formatter);
  }
  return formatter;
}

/** UTC 밀리초 순간을 시간대의 벽시계 값 `YYYY-MM-DDTHH:mm:ss`로 (기기 시간대와 무관) */
export function instantToZonedWallClock(epochMs: number, timeZone: string): string {
  const parts = formatterFor(timeZone).formatToParts(new Date(epochMs));
  const pick = (type: Intl.DateTimeFormatPartTypes) => parts.find((part) => part.type === type)?.value ?? '00';
  // 일부 엔진은 자정을 "24"로 내보내요
  const hour = pick('hour') === '24' ? '00' : pick('hour');
  return `${pick('year')}-${pick('month')}-${pick('day')}T${hour}:${pick('minute')}:${pick('second')}`;
}

/**
 * 사진의 여행지 현지 날짜·시각.
 * offset이 있으면 순간으로 바꿔 여행 시간대로 옮기고, 없으면 벽시계를 그대로 현지 시각으로 봐요.
 * 촬영 시각이 없거나 형식이 틀리면 null.
 */
export function photoLocalMoment(facts: Pick<PhotoFacts, 'takenAt' | 'offset'>, timeZone: string): LocalMoment | null {
  if (!facts.takenAt) return null;
  const wall = parseWallClock(facts.takenAt);
  if (!wall) return null;
  const offsetMinutes = facts.offset ? offsetToMinutes(facts.offset.trim()) : undefined;
  if (offsetMinutes === undefined || !isValidTimeZone(timeZone)) {
    return {
      date: facts.takenAt.slice(0, 10),
      time: facts.takenAt.slice(11, 16),
      assumedLocal: true,
    };
  }
  const epochMs = Date.UTC(wall.y, wall.mo - 1, wall.d, wall.h, wall.mi, wall.s) - offsetMinutes * 60_000;
  const zoned = instantToZonedWallClock(epochMs, timeZone);
  return { date: zoned.slice(0, 10), time: zoned.slice(11, 16), assumedLocal: false };
}

// ───────────────────────── 매칭 ─────────────────────────

function placeLabel(place: Place | undefined, fallback: string): string {
  return place?.name ?? fallback;
}

function intervalDistance(minute: number, start: number, end: number): number {
  if (minute < start) return start - minute;
  if (minute > end) return minute - end;
  return 0;
}

function safeMinutes(time: string | undefined): number | undefined {
  if (!time) return undefined;
  try {
    return timeToMinutes(time);
  } catch {
    return undefined;
  }
}

/** 같은 장소의 일정·방문 기록을 하나의 후보로 묶어요 */
function mergeCandidates(list: MatchCandidate[]): MatchCandidate[] {
  const byKey = new Map<string, MatchCandidate>();
  for (const candidate of list) {
    const existing = byKey.get(candidate.key);
    if (!existing) {
      byKey.set(candidate.key, { ...candidate });
      continue;
    }
    const apart = Math.min(existing.minutesApart ?? Infinity, candidate.minutesApart ?? Infinity);
    byKey.set(candidate.key, {
      ...existing,
      // 방문 기록 이름이 있으면 그 이름을 써요
      label: candidate.visitId && !existing.visitId ? candidate.label : existing.label,
      // 같은 장소 방문 기록이 둘 이상이면 어느 쪽인지 정하지 않고 장소에만 붙여요
      visitId: existing.visitId && candidate.visitId && existing.visitId !== candidate.visitId ? undefined : existing.visitId ?? candidate.visitId,
      scheduleItemId: existing.scheduleItemId ?? candidate.scheduleItemId,
      time: existing.time ?? candidate.time,
      distanceMeters: existing.distanceMeters ?? candidate.distanceMeters,
      minutesApart: Number.isFinite(apart) ? apart : undefined,
    });
  }
  return [...byKey.values()];
}

/** 그날, 기준 시간 안에 드는 일정·방문 기록 후보 */
function timeCandidates(trip: MatchTrip, date: LocalDate, minute: number, maxMinutes: number, allowPlace: (placeId: string | undefined) => boolean): MatchCandidate[] {
  const out: MatchCandidate[] = [];
  for (const item of trip.schedule as ScheduleItem[]) {
    if (item.date !== date || !allowPlace(item.placeId)) continue;
    const start = safeMinutes(item.start);
    const end = safeMinutes(item.end);
    if (start === undefined || end === undefined) continue;
    const apart = intervalDistance(minute, start, Math.max(start, end));
    if (apart > maxMinutes) continue;
    const place = trip.places.find((p) => p.id === item.placeId);
    out.push({ key: `place:${item.placeId}`, label: placeLabel(place, '일정'), placeId: item.placeId, scheduleItemId: item.id, time: item.start, minutesApart: apart });
  }
  for (const visit of trip.visits as Visit[]) {
    if (visit.date !== date || !allowPlace(visit.placeId)) continue;
    const at = safeMinutes(visit.time);
    if (at === undefined) continue;
    const apart = Math.abs(minute - at);
    if (apart > maxMinutes) continue;
    out.push({
      key: visit.placeId ? `place:${visit.placeId}` : `visit:${visit.id}`,
      label: visit.title,
      placeId: visit.placeId,
      visitId: visit.id,
      time: visit.time,
      minutesApart: apart,
    });
  }
  return mergeCandidates(out);
}

/** 장소 후보에 그날의 일정·방문 기록 id를 붙여요 (같은 장소 방문 기록이 하나일 때만 visitId) */
function enrichPlace(trip: MatchTrip, place: Place, date: LocalDate, minute: number, distanceMeters: number): MatchCandidate {
  const items = trip.schedule.filter((item) => item.date === date && item.placeId === place.id);
  const visits = trip.visits.filter((visit) => visit.date === date && visit.placeId === place.id);
  const item = items[0];
  const visit = visits.length === 1 ? visits[0] : undefined;
  const times = [
    ...items.map((i) => {
      const s = safeMinutes(i.start);
      const e = safeMinutes(i.end);
      return s === undefined || e === undefined ? Infinity : intervalDistance(minute, s, Math.max(s, e));
    }),
    ...visits.map((v) => {
      const at = safeMinutes(v.time);
      return at === undefined ? Infinity : Math.abs(minute - at);
    }),
  ];
  const minutesApart = times.length > 0 ? Math.min(...times) : Infinity;
  return {
    key: `place:${place.id}`,
    label: place.name,
    placeId: place.id,
    visitId: visit?.id,
    scheduleItemId: item?.id,
    time: visit?.time ?? item?.start,
    distanceMeters: Math.round(distanceMeters),
    minutesApart: Number.isFinite(minutesApart) ? minutesApart : undefined,
  };
}

const byCloseness = (a: MatchCandidate, b: MatchCandidate) =>
  (a.distanceMeters ?? Infinity) - (b.distanceMeters ?? Infinity) || (a.minutesApart ?? Infinity) - (b.minutesApart ?? Infinity) || a.label.localeCompare(b.label);

/**
 * 사진 한 장을 여행에 맞춰 봐요. 아무것도 고치지 않아요.
 */
export function matchPhoto(facts: PhotoFacts, trip: MatchTrip, thresholds: MatchThresholds = DEFAULT_MATCH_THRESHOLDS): PhotoMatch {
  const moment = photoLocalMoment(facts, trip.timezone);
  if (!moment) {
    return { status: 'no-time', reason: '촬영 시각이 없어요. 날짜를 직접 골라 주세요. 파일 수정일로 추측하지 않아요.' };
  }
  if (moment.date < trip.startDate || moment.date > trip.endDate) {
    return { status: 'outside-trip', moment, reason: '여행 기간 밖에 찍은 사진이에요. 필요하면 날짜를 골라 이 여행에 넣을 수 있어요.' };
  }

  const radius = Math.max(1, thresholds.distanceMeters);
  const window = Math.max(1, thresholds.minutes);
  const minute = timeToMinutes(moment.time);
  const hasGps = typeof facts.lat === 'number' && typeof facts.lng === 'number' && Number.isFinite(facts.lat) && Number.isFinite(facts.lng);

  // 1) GPS
  if (hasGps) {
    const photo = { lat: facts.lat as number, lng: facts.lng as number };
    const near = trip.places
      .filter((place): place is Place & { lat: number; lng: number } => typeof place.lat === 'number' && typeof place.lng === 'number')
      .map((place) => ({ place, meters: haversineKm(photo, place) * 1000 }))
      .filter((entry) => entry.meters <= radius)
      .map((entry) => enrichPlace(trip, entry.place, moment.date, minute, entry.meters))
      .sort(byCloseness);
    // 시간대 정보가 없으면 위치가 맞아도 자동으로 붙이지 않아요 (그날이 맞는지 확신할 수 없어요)
    const gpsResult = (target: MatchCandidate, reason: string): PhotoMatch =>
      moment.assumedLocal
        ? { status: 'suggested', moment, by: 'gps', target, reason: `${reason} 촬영 시각에 시간대 정보가 없어 한 번 확인해 주세요.` }
        : { status: 'matched', moment, by: 'gps', target, reason };
    const [only] = near;
    if (near.length === 1 && only) {
      return gpsResult(only, `사진 위치가 ${only.label}에서 ${radius}m 안이에요.`);
    }
    if (near.length > 1) {
      const timed = near.filter((candidate) => candidate.minutesApart !== undefined && candidate.minutesApart <= window);
      const [single] = timed;
      if (timed.length === 1 && single) {
        return gpsResult(single, `가까운 곳 중 ${single.label}만 촬영 시각(${window}분 안)과 맞아요.`);
      }
      return { status: 'ambiguous', moment, by: 'gps', candidates: near, reason: '사진 주변에 담은 장소가 여러 곳이에요. 위치만으로 정하지 않을게요.' };
    }
  }

  // 2) 시각. GPS가 있는데 멀리 떨어진 좌표의 장소는 후보에서 빼요.
  const allowPlace = (placeId: string | undefined): boolean => {
    if (!hasGps || !placeId) return true;
    const place = trip.places.find((p) => p.id === placeId);
    if (!place || typeof place.lat !== 'number' || typeof place.lng !== 'number') return true;
    return haversineKm({ lat: facts.lat as number, lng: facts.lng as number }, { lat: place.lat, lng: place.lng }) * 1000 <= radius;
  };
  const timed = timeCandidates(trip, moment.date, minute, window, allowPlace).sort(byCloseness);
  const [only] = timed;
  if (timed.length === 1 && only) {
    // 시각만 맞아요 → 자동으로 붙이지 않고 제안해요
    const why = hasGps ? '사진 위치로는 확인되지 않아요' : '사진에 위치 정보가 없어요';
    return { status: 'suggested', moment, by: 'time', target: only, reason: `촬영 시각이 ${only.label} 시간과 ${window}분 안이에요. ${why}. 맞으면 눌러 붙여 주세요.` };
  }
  if (timed.length > 1) {
    return { status: 'ambiguous', moment, by: 'time', candidates: timed, reason: '촬영 시각에 맞는 일정이 여러 개예요. 어디에 붙일지 골라 주세요.' };
  }

  return { status: 'day-only', moment, reason: hasGps ? '맞는 장소가 없어 이 날짜에만 담아요.' : '사진에 위치 정보가 없고 맞는 시각의 일정도 없어 이 날짜에만 담아요.' };
}

/** 결과에서 바로 붙일 대상 (matched만). suggested·ambiguous는 사용자가 확인하거나 골라야 해요. */
export function autoTarget(match: PhotoMatch): MatchCandidate | null {
  return match.status === 'matched' ? match.target : null;
}

/** 여행 날짜 목록 안에 드는 날짜인지 (사용자가 직접 고른 날짜 검증용) */
export function isTripDate(trip: Pick<Trip, 'startDate' | 'endDate'>, date: string): boolean {
  return isValidDate(date) && date >= trip.startDate && date <= trip.endDate;
}
