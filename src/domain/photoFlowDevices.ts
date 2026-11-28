/**
 * 사진 흐름 — 기기 시계 어긋남 찾기 (순수 함수, 제안만 하고 절대 저절로 고치지 않아요).
 *
 * 방법: 기기마다 사진을 "들른 곳"(300m·60분 묶음)으로 묶고, 기준 기기(정확한 시각 근거가 가장 많은 기기)가 아닌 기기의 들른 곳마다
 * **같은 곳(500m 안)**에 다른 기기가 들른 때와 평균 시각 차이를 봐요. 두 기기가 한 곳에서 고르게 찍으면 평균 차이가 시계 차이예요.
 * 차이를 모아(±15분) 가장 많은 사진이 가리키는 차이를 고르고, 그 차이들의 중앙값을 보정값으로 제안해요.
 * - 비교한 사진이 3장 이상이고 들른 곳 2곳 이상이 같은 차이를 가리키며, 비교할 수 있었던 사진의 60% 이상일 때만
 * - 차이가 30분 이상일 때만
 * GPS가 없는 기기 사진은 비교할 수 없어요.
 */
import { formatDuration } from './date';
import { haversineKm } from './geo';
import type { DeviceClockHint, ResolvedPhoto } from './photoFlow';

export const DEVICE_NEAR_M = 500;
export const DEVICE_MIN_PHOTOS = 3;
export const DEVICE_MIN_VISITS = 2;
export const DEVICE_MIN_OFFSET_MIN = 30;
const VISIT_RADIUS_M = 300;
const VISIT_GAP_MIN = 60;
const WINDOW_MIN = 12 * 60;
const TOLERANCE_MIN = 15;
const MINUTE = 60_000;

type Located = ResolvedPhoto & { instant: number; lat: number; lng: number; device: string };

interface DeviceVisit {
  device: string;
  /** 평균 순간 */
  mean: number;
  end: number;
  lat: number;
  lng: number;
  count: number;
}

const isLocated = (photo: ResolvedPhoto): photo is Located =>
  typeof photo.instant === 'number' && typeof photo.lat === 'number' && typeof photo.lng === 'number' && typeof photo.device === 'string';

const STRONG = new Set(['exif-offset', 'gps-utc']);

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 ? (sorted[mid] as number) : ((sorted[mid - 1] as number) + (sorted[mid] as number)) / 2;
}

/** 한 기기 사진(시각 순)을 들른 곳으로 */
function visitsOf(list: readonly Located[]): DeviceVisit[] {
  const visits: (DeviceVisit & { sum: number; sumLat: number; sumLng: number })[] = [];
  for (const photo of list) {
    const last = visits.at(-1);
    if (last && photo.instant - last.end <= VISIT_GAP_MIN * MINUTE && haversineKm(last, photo) * 1000 <= VISIT_RADIUS_M) {
      last.count += 1;
      last.sum += photo.instant;
      last.sumLat += photo.lat;
      last.sumLng += photo.lng;
      last.end = photo.instant;
      last.mean = last.sum / last.count;
      last.lat = last.sumLat / last.count;
      last.lng = last.sumLng / last.count;
      continue;
    }
    visits.push({ device: photo.device, mean: photo.instant, end: photo.instant, lat: photo.lat, lng: photo.lng, count: 1, sum: photo.instant, sumLat: photo.lat, sumLng: photo.lng });
  }
  return visits.map(({ device, mean, end, lat, lng, count }) => ({ device, mean, end, lat, lng, count }));
}

export function deviceClockHints(photos: readonly ResolvedPhoto[]): DeviceClockHint[] {
  const located = photos.filter(isLocated).sort((a, b) => a.instant - b.instant || a.id.localeCompare(b.id));
  const byDevice = new Map<string, Located[]>();
  for (const photo of located) {
    const list = byDevice.get(photo.device) ?? [];
    list.push(photo);
    byDevice.set(photo.device, list);
  }
  if (byDevice.size < 2) return [];
  const totals = new Map<string, number>();
  for (const photo of photos) if (photo.device) totals.set(photo.device, (totals.get(photo.device) ?? 0) + 1);
  const share = new Map<string, number>();
  for (const [device, list] of byDevice) share.set(device, list.filter((photo) => STRONG.has(photo.timeSource)).length / list.length);
  const strongShare = (device: string) => share.get(device) ?? 0;
  const ranked = [...byDevice.keys()].sort((a, b) => strongShare(b) - strongShare(a) || (byDevice.get(b)?.length ?? 0) - (byDevice.get(a)?.length ?? 0) || a.localeCompare(b));
  const reference = ranked[0] as string;
  const visits = new Map<string, DeviceVisit[]>();
  for (const [device, list] of byDevice) visits.set(device, visitsOf(list));

  const hints: DeviceClockHint[] = [];
  for (const device of ranked) {
    if (device === reference) continue;
    const mine = visits.get(device) ?? [];
    const others = [...visits].filter(([name]) => name !== device).flatMap(([, list]) => list);
    // 들른 곳마다 같은 곳 다른 기기 방문과의 차이(분)
    const compared: { count: number; diffs: number[] }[] = [];
    for (const visit of mine) {
      const diffs: number[] = [];
      for (const other of others) {
        const diff = (other.mean - visit.mean) / MINUTE;
        if (Math.abs(diff) > WINDOW_MIN || Math.abs(other.lat - visit.lat) > 0.01) continue;
        if (haversineKm(visit, other) * 1000 <= DEVICE_NEAR_M) diffs.push(diff);
      }
      if (diffs.length) compared.push({ count: visit.count, diffs });
    }
    const comparable = compared.reduce((sum, entry) => sum + entry.count, 0);
    if (comparable < DEVICE_MIN_PHOTOS) continue;
    // 후보 차이마다 ±15분 안을 가리키는 사진 수
    let best: { center: number; photos: number; visits: number } | undefined;
    for (const candidate of compared.flatMap((entry) => entry.diffs)) {
      let support = 0;
      let supportVisits = 0;
      for (const entry of compared) {
        if (entry.diffs.some((diff) => Math.abs(diff - candidate) <= TOLERANCE_MIN)) {
          support += entry.count;
          supportVisits += 1;
        }
      }
      if (!best || support > best.photos || (support === best.photos && Math.abs(candidate) < Math.abs(best.center))) best = { center: candidate, photos: support, visits: supportVisits };
    }
    if (!best || best.photos < DEVICE_MIN_PHOTOS || best.visits < DEVICE_MIN_VISITS || best.photos < comparable * 0.6) continue;
    const center = best.center;
    const matched: number[] = [];
    for (const entry of compared) {
      let nearest: number | undefined;
      for (const diff of entry.diffs) if (nearest === undefined || Math.abs(diff - center) < Math.abs(nearest - center)) nearest = diff;
      if (nearest !== undefined && Math.abs(nearest - center) <= TOLERANCE_MIN) for (let i = 0; i < entry.count; i += 1) matched.push(nearest);
    }
    const offsetMinutes = Math.round(median(matched));
    if (Math.abs(offsetMinutes) < DEVICE_MIN_OFFSET_MIN) continue;
    const direction = offsetMinutes < 0 ? '빨라' : '느려';
    hints.push({
      device,
      offsetMinutes,
      photoCount: totals.get(device) ?? 0,
      evidence: `같은 곳에서 찍은 사진 ${matched.length}장(${best.visits}곳)을 ${reference}와 비교하니 ${device} 시계가 약 ${formatDuration(Math.abs(offsetMinutes))} ${direction} 보여요.`,
    });
  }
  return hints;
}
