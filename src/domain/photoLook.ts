/**
 * 사진끼리 같은 곳에서 찍은 것처럼 보이는지, 그리고 올린 순서대로 묶기 (순수 함수, 입출력 없음).
 *
 * 비교: 장면 벡터(sceneNet)가 있으면 그것으로, 없으면 색·밝기 배치로 비교해요. 값은 "같은 곳일 증거"(로그 가능도 비율)예요.
 *   계수는 같은 사람이 여러 곳에서 찍은 공개 사진 3,996장(344개 여행)의 절반으로 맞추고 나머지 절반으로 확인했어요 (docs/photo-scene-model.md).
 * 묶기: 앞 사진 하나와만 견주면 한 번 다르게 보일 때마다 쪼개져요. 그래서 전체를 가장 그럴듯하게 나누는 자리를 한꺼번에 찾아요(동적 계획법).
 *   사진 한 장을 앞 묶음에 붙이는 점수 = 묶음의 마지막 여섯 장과의 증거 평균 + ln(한 곳에서 보통 찍는 장수 − 1).
 */
import { type LatLng, haversineKm } from './geo';

/** 사진 특징: 4×4 칸 평균 색(RGB 0~1, 48개) + 8×8 밝기 모양(0/1, 64개) */
export type PhotoFeature = readonly number[];
export const FEATURE_LENGTH = 48 + 64;

/**
 * 16×16 RGBA 픽셀(길이 1024) → 특징. 캔버스에서 사진을 16×16으로 줄여 읽은 값을 넣어요.
 */
export function featureFromPixels(rgba: ArrayLike<number>, size = 16): PhotoFeature | null {
  if (rgba.length < size * size * 4 || size % 4 !== 0 || size % 8 !== 0) return null;
  const color: number[] = [];
  const cell = size / 4;
  for (let gy = 0; gy < 4; gy += 1) {
    for (let gx = 0; gx < 4; gx += 1) {
      let r = 0;
      let g = 0;
      let b = 0;
      for (let y = gy * cell; y < (gy + 1) * cell; y += 1) {
        for (let x = gx * cell; x < (gx + 1) * cell; x += 1) {
          const at = (y * size + x) * 4;
          r += Number(rgba[at]);
          g += Number(rgba[at + 1]);
          b += Number(rgba[at + 2]);
        }
      }
      const n = cell * cell * 255;
      color.push(r / n, g / n, b / n);
    }
  }
  const block = size / 8;
  const gray: number[] = [];
  for (let gy = 0; gy < 8; gy += 1) {
    for (let gx = 0; gx < 8; gx += 1) {
      let sum = 0;
      for (let y = gy * block; y < (gy + 1) * block; y += 1) {
        for (let x = gx * block; x < (gx + 1) * block; x += 1) {
          const at = (y * size + x) * 4;
          sum += 0.299 * Number(rgba[at]) + 0.587 * Number(rgba[at + 1]) + 0.114 * Number(rgba[at + 2]);
        }
      }
      gray.push(sum / (block * block));
    }
  }
  const mean = gray.reduce((a, b) => a + b, 0) / gray.length;
  return [...color, ...gray.map((value) => (value > mean ? 1 : 0))];
}

/** 두 사진이 얼마나 다른지 (0 같음 ~ 1 아주 다름) */
export function featureDistance(a: PhotoFeature, b: PhotoFeature): number {
  if (a.length !== FEATURE_LENGTH || b.length !== FEATURE_LENGTH) return 1;
  let color = 0;
  for (let i = 0; i < 48; i += 1) color += Math.abs((a[i] as number) - (b[i] as number));
  color /= 48;
  let bits = 0;
  for (let i = 48; i < FEATURE_LENGTH; i += 1) if (a[i] !== b[i]) bits += 1;
  // 다른 장면의 평균 색 차이는 대개 0.15~0.3이라 0.25를 "아주 다름"으로 봐요
  return 0.6 * Math.min(1, color / 0.25) + 0.4 * (bits / 64);
}

/** 사진 한 장의 비교용 모습 (둘 다 기기 안에서만 계산하고 저장하지 않아요) */
export interface PhotoLook {
  color?: PhotoFeature;
  /** sceneNet의 장면 벡터 (평균을 빼고 길이 1) */
  scene?: Float32Array;
}

/** 두 사진이 같은 곳일 증거 (0보다 크면 같은 곳 쪽). 비교할 값이 없으면 undefined */
export function sameSpotEvidence(a: PhotoLook | undefined, b: PhotoLook | undefined): number | undefined {
  if (a?.scene && b?.scene && a.scene.length === b.scene.length) {
    let dot = 0;
    for (let i = 0; i < a.scene.length; i += 1) dot += (a.scene[i] as number) * (b.scene[i] as number);
    return 5.14 * dot - 0.54;
  }
  if (a?.color && b?.color) return 1.2 - 2.35 * featureDistance(a.color, b.color);
  return undefined;
}

/** 묶는 정도: 촘촘히(조금만 달라도 나눔) · 보통 · 넓게 */
export type Tightness = 'fine' | 'normal' | 'wide';
/**
 * attach = 증거가 없을 때 앞 사진과 같은 곳으로 보는 정도(로그 승산), single = 한 장짜리 묶음 벌점.
 * 보통은 한 곳에 1장·2장·3장·5장·전부씩 올린 경우를 모두 재서, 어느 쪽에서도 크게 틀리지 않는 값이에요 (docs/photo-scene-model.md).
 */
const PRIOR: Record<Tightness, { attach: number; single: number }> = {
  fine: { attach: -0.15, single: 0 },
  normal: { attach: 0.3, single: 0.3 },
  wide: { attach: 1.1, single: 0.6 },
};
/** 한 머문 곳에 넣는 최대 사진 수 */
export const MAX_GROUP = 30;
/** 비교할 값을 하나도 못 읽은 사진만 이어지면 이만큼씩 끊어요 */
export const UNKNOWN_GROUP = 6;
/** 견주는 앞 사진 수 */
const LOOK_BACK = 6;
/** GPS가 있는 두 사진: 이 안이면 같은 곳, 이보다 멀면 반드시 다른 곳 */
const SAME_PLACE_M = 300;
const OTHER_PLACE_M = 1000;
const SAME_PLACE_BONUS = 3;
/** 시각을 아는 두 사진이 이만큼 떨어지면 반드시 다른 곳 */
const OTHER_TIME_MIN = 90;

export interface LookItem {
  id: string;
  look?: PhotoLook;
  /** 사진의 GPS */
  gps?: LatLng;
  /** 촬영 시각을 알면 그 순간 (분) */
  minute?: number;
}

/** 순서를 지키며 같은 곳끼리 묶어요 */
export function groupByLook(items: readonly LookItem[], tightness: Tightness = 'normal'): string[][] {
  const { attach, single } = PRIOR[tightness];
  const n = items.length;
  // 묶음이 이 자리보다 앞에서 시작하면 안 돼요 (GPS가 1km 넘게 떨어졌거나 시각이 90분 넘게 떨어진 짝)
  const earliest = new Array<number>(n).fill(0);
  const bonus = new Array<number>(n).fill(0);
  const bonusFrom = new Array<number>(n).fill(-1);
  let gpsAt = -1;
  let timeAt = -1;
  items.forEach((item, j) => {
    if (item.gps) {
      const before = gpsAt >= 0 ? items[gpsAt]?.gps : undefined;
      const meters = before ? haversineKm(before, item.gps) * 1000 : undefined;
      if (meters !== undefined && meters > OTHER_PLACE_M) earliest[j] = gpsAt + 1;
      else if (meters !== undefined && meters <= SAME_PLACE_M) {
        bonus[j] = SAME_PLACE_BONUS;
        bonusFrom[j] = gpsAt;
      }
      gpsAt = j;
    }
    if (item.minute !== undefined) {
      const before = timeAt >= 0 ? items[timeAt]?.minute : undefined;
      if (before !== undefined && Math.abs(item.minute - before) > OTHER_TIME_MIN) earliest[j] = Math.max(earliest[j] as number, timeAt + 1);
      timeAt = j;
    }
    earliest[j] = Math.max(earliest[j] as number, j > 0 ? (earliest[j - 1] as number) : 0);
  });
  // near[j][d] = j와 j-d의 증거
  const near = items.map((item, j) => Array.from({ length: Math.min(LOOK_BACK, j) }, (_, d) => sameSpotEvidence(items[j - d - 1]?.look, item.look)));
  const best = new Array<number>(n + 1).fill(-Infinity);
  const cut = new Array<number>(n + 1).fill(0);
  best[0] = 0;
  for (let i = 0; i < n; i += 1) {
    let score = best[i] as number;
    let blind = !items[i]?.look;
    for (let j = i; j < Math.min(n, i + MAX_GROUP); j += 1) {
      if ((earliest[j] as number) > i) break;
      if (j > i) {
        blind &&= !items[j]?.look;
        if (blind && j - i >= UNKNOWN_GROUP) break;
        const known = (near[j] as (number | undefined)[]).slice(0, j - i).filter((value): value is number => value !== undefined);
        score += attach + (known.length > 0 ? known.reduce((sum, value) => sum + value, 0) / known.length : 0);
        if ((bonusFrom[j] as number) >= i) score += bonus[j] as number;
      }
      const total = score - (j === i ? single : 0);
      if (total > (best[j + 1] as number)) {
        best[j + 1] = total;
        cut[j + 1] = i;
      }
    }
  }
  const groups: string[][] = [];
  for (let end = n; end > 0; end = cut[end] as number) groups.push(items.slice(cut[end] as number, end).map((item) => item.id));
  return groups.reverse();
}

/** 다음 묶음이 이미 있는 묶음(마지막 사진들)에 이어지는 한 곳인지: 함께 놓고 나눠도 그 사이가 갈라지지 않으면 이어져요 */
export function continuesGroup(lastLooks: readonly (PhotoLook | undefined)[], nextLooks: readonly (PhotoLook | undefined)[], tightness: Tightness = 'normal'): boolean {
  const last = lastLooks.slice(-LOOK_BACK);
  if (nextLooks.length === 0 || last.at(-1) === undefined || nextLooks[0] === undefined) return false;
  const groups = groupByLook([...last, ...nextLooks].map((look, index) => ({ id: String(index), ...(look ? { look } : {}) })), tightness);
  return groups.some((group) => group.includes(String(last.length - 1)) && group.includes(String(last.length)));
}
