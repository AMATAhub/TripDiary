/**
 * 고른 사진에 촬영 시각·위치(GPS)가 얼마나 남아 있는지 세는 순수 함수.
 *
 * 이미 분석한 사진의 촬영 정보(`PhotoFacts`)만 읽어요. 파일을 다시 열거나 분석을 다시 부르지 않아요.
 *
 * 입력 `LocationSummaryItem`은 사진 흐름의 `FlowItem`(useFlowSession)과
 * 사진 가져오기의 `ImportItem`(importModel)을 그대로 넘길 수 있게 둘이 함께 가진 칸만 받아요.
 * - 셈에 넣는 사진(모수) = `state === 'done'` + `photo`가 있음 + `duplicateOf`가 없음
 * - 빼는 사진 = 실패(HEIC·형식 문제, `state === 'failed'`), 중복(`duplicateOf`), 아직 분석하지 않은 사진
 *   ('여기까지만 보기'로 멈춰 `waiting`·`working`으로 남은 사진)
 */
import type { PhotoFacts } from '@/domain/photoMatch';

/** none = 시각·GPS 둘 다 없음(기기 이름만 있어도), time-only = 시각만, located = GPS 있음(시각이 없어도) */
export type LocationClass = 'none' | 'time-only' | 'located';

export interface LocationSummaryItem {
  state: 'waiting' | 'working' | 'done' | 'failed';
  photo?: { facts: PhotoFacts };
  duplicateOf?: string;
}

export interface LocationSummary {
  /** 모수: 분석에 성공했고 중복이 아닌 사진 수 (= none + timeOnly + located) */
  total: number;
  /** 촬영 정보가 아예 없는 사진 */
  none: number;
  /** 시각만 있고 위치가 없는 사진 */
  timeOnly: number;
  /** 위치가 있는 사진 */
  located: number;
  /** 위치가 없는 사진 (= none + timeOnly) */
  missing: number;
  /** 셈에 넣은 사진 중 가장 많이 나온 기기 이름 (같으면 먼저 나온 것). 방법 안내 순서에 써요 */
  device?: string;
}

/** 위치 없는 사진이 모수의 이 비율 이상이면 안내를 보여요 */
export const LOCATION_NOTICE_THRESHOLD = 0.5;

/** EXIF 촬영 시각(벽시계)이 있는지. GPS 위성 시각(`gpsUtc`)만 있는 것은 촬영 시각으로 보지 않아요 */
export function hasTakenTime(facts: PhotoFacts): boolean {
  return typeof facts.takenAt === 'string' && facts.takenAt.length > 0;
}

/** 위도·경도가 둘 다 있는지 */
export function hasLocation(facts: PhotoFacts): boolean {
  return typeof facts.lat === 'number' && Number.isFinite(facts.lat) && typeof facts.lng === 'number' && Number.isFinite(facts.lng);
}

export function classifyLocation(facts: PhotoFacts): LocationClass {
  if (hasLocation(facts)) return 'located';
  if (hasTakenTime(facts)) return 'time-only';
  return 'none';
}

/** 셈에 넣는 사진인지 (분석 성공 + 중복 아님) */
export function isCountedItem(item: LocationSummaryItem): item is LocationSummaryItem & { photo: { facts: PhotoFacts } } {
  return item.state === 'done' && !!item.photo && !item.duplicateOf;
}

export function summarizeLocations(items: readonly LocationSummaryItem[]): LocationSummary {
  let none = 0;
  let timeOnly = 0;
  let located = 0;
  const devices = new Map<string, number>();
  for (const item of items) {
    if (!isCountedItem(item)) continue;
    const { facts } = item.photo;
    const kind = classifyLocation(facts);
    if (kind === 'located') located += 1;
    else if (kind === 'time-only') timeOnly += 1;
    else none += 1;
    const device = facts.device?.trim();
    if (device) devices.set(device, (devices.get(device) ?? 0) + 1);
  }
  let device: string | undefined;
  let best = 0;
  // Map은 넣은 순서를 지켜서, 장수가 같으면 먼저 나온 기기가 남아요
  for (const [name, count] of devices) {
    if (count > best) {
      best = count;
      device = name;
    }
  }
  const total = none + timeOnly + located;
  return { total, none, timeOnly, located, missing: none + timeOnly, ...(device ? { device } : {}) };
}

/** 모수가 1장 이상이고 위치 없는 사진이 기준 비율 이상이면 안내를 보여요. 모수 0(모두 HEIC 등)이면 보이지 않아요 */
export function shouldShowLocationNotice(summary: Pick<LocationSummary, 'total' | 'missing'>): boolean {
  if (summary.total < 1) return false;
  return summary.missing >= summary.total * LOCATION_NOTICE_THRESHOLD;
}

/** 기기 이름이 Apple로 시작하면(EXIF Make) 아이폰 방법을 먼저 보여요. Make 없이 Model만 있는 `iPhone …`도 같아요 */
export function isAppleDevice(device: string | undefined): boolean {
  const name = device?.trim().toLowerCase() ?? '';
  return name.startsWith('apple') || name.startsWith('iphone');
}
