/**
 * 사진으로 여행 흐름 복원 (웹 1차) — 공용 계약(타입). 엔진 구현은 이 파일의 buildPhotoFlow가 맡아요.
 * 원칙: 아무것도 고치지 않고 결과만 돌려줘요. 모르는 것은 지어내지 않고, 확실할 때만 '높음' 신뢰도예요.
 */
import type { LocalDate } from './date';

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
}

export type MoveMode = 'walk' | 'transit' | 'drive' | 'flight' | 'unknown';

export interface FlowMove {
  fromStopId: string;
  toStopId: string;
  km: number;
  minutes: number;
  /** 거리·시간으로 추정한 수단 (관찰 아님) */
  mode: MoveMode;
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
  suggestedTrip?: { startDate: LocalDate; endDate: LocalDate; timezone: string; destinations: { name: string; countryCode: string; lat: number; lng: number }[] };
  resolved: ResolvedPhoto[];
  stats: { total: number; withTime: number; withGps: number; bySource: Record<TimeSource, number> };
}

export type FlowQuestion =
  | { kind: 'late-night'; photoIds: string[]; date: LocalDate; message: string }
  | { kind: 'ambiguous-place'; stopId: string; candidates: { id: string; name: string; meters: number }[]; message: string }
  | { kind: 'device-clock'; device: string; offsetMinutes: number; message: string };
