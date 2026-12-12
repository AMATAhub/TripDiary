/**
 * 촬영 시각이 없는 사진을 "올린 순서 + 사진끼리 비슷한지"로 동선에 놓기 (순수 함수, 입출력 없음).
 * 오래전 여행 사진처럼 위치·시각 정보가 지워진 사진도 흐름(buildPhotoFlow)에 들어가게, 엔진 입력을 만들어 줘요.
 *
 * 1. 묶기: 올린 순서대로 보면서, 앞 사진과 많이 다르면(색 배치·밝기 모양) 새 머문 곳으로 나눠요.
 * 2. 날 나누기: 묶음을 순서 그대로 고른 날들에 사진 수 비율로 나눠요(한 묶음은 한 날에).
 * 3. 시각: 하루 안에서 묶음마다 09:00~21:00에 고르게, 묶음 안 사진은 1분씩 띄워 순서를 지켜요.
 * 4. 위치: 사진에 GPS가 있으면 그대로, 없으면 여행지 도시 좌표로 자리만 잡고 approx로 표시해요(장소·거리를 추정하지 않아요).
 * 결과는 추정이에요 — 화면이 "올린 순서로 추정"이라고 알리고, 저장할 때도 확인한 사실(instant)로 남기지 않아요.
 */
import type { LocalDate } from './date';
import type { FlowPhotoInput } from './photoFlow';
import { spreadTime } from './photoRoutePin';

/** 사진 특징: 4×4 칸 평균 색(RGB 0~1, 48개) + 8×8 밝기 모양(0/1, 64개) */
export type PhotoFeature = readonly number[];
export const FEATURE_LENGTH = 48 + 64;
/** 이 값보다 다르면 다른 곳으로 봐요 (0 같음 ~ 1 아주 다름) */
export const SIMILAR_THRESHOLD = 0.42;
/** 한 머문 곳에 넣는 최대 사진 수 (특징을 못 읽은 사진은 이만큼씩 끊어요) */
export const MAX_GROUP = 30;
const UNKNOWN_GROUP = 6;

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

/**
 * 올린 순서대로 비슷한 사진끼리 묶어요. 앞 사진과도, 묶음 첫 사진과도 많이 다르면 새 묶음이에요.
 * 특징이 없는 사진은 앞 묶음에 붙이되, 특징 없는 사진만 이어지면 UNKNOWN_GROUP장씩 끊어요.
 */
export function groupBySimilarity(ids: readonly string[], features: ReadonlyMap<string, PhotoFeature>, threshold = SIMILAR_THRESHOLD): string[][] {
  const groups: string[][] = [];
  let current: string[] = [];
  let firstFeature: PhotoFeature | undefined;
  let prevFeature: PhotoFeature | undefined;
  let unknownRun = 0;
  const close = () => {
    if (current.length > 0) groups.push(current);
    current = [];
    firstFeature = undefined;
    prevFeature = undefined;
    unknownRun = 0;
  };
  for (const id of ids) {
    const feature = features.get(id);
    if (current.length >= MAX_GROUP) close();
    if (!feature) {
      if (unknownRun >= UNKNOWN_GROUP && !firstFeature) close();
      current.push(id);
      unknownRun += 1;
      continue;
    }
    const far = prevFeature && featureDistance(prevFeature, feature) > threshold && (!firstFeature || featureDistance(firstFeature, feature) > threshold);
    const unknownOnly = current.length > 0 && !firstFeature && unknownRun >= UNKNOWN_GROUP;
    if (far || unknownOnly) close();
    current.push(id);
    firstFeature ??= feature;
    prevFeature = feature;
  }
  close();
  return groups;
}

export interface SequencePoint {
  lat: number;
  lng: number;
}

/** 묶음 → 날짜: 사진 수 비율로 고른 날들에 순서대로 나눠요 (한 묶음은 한 날) */
export function spreadGroupsOverDays(groups: readonly (readonly string[])[], days: readonly LocalDate[]): LocalDate[] {
  const total = groups.reduce((sum, group) => sum + group.length, 0);
  let before = 0;
  return groups.map((group) => {
    // 묶음의 가운데 사진이 놓일 자리로 날을 정해요
    const middle = before + group.length / 2;
    before += group.length;
    const index = total > 0 ? Math.min(days.length - 1, Math.floor((middle / total) * days.length)) : 0;
    return days[Math.max(0, index)] as LocalDate;
  });
}

const pad = (value: number) => String(value).padStart(2, '0');

export interface SequencedPhoto {
  /** 정한 날짜·시각 (HH:mm) */
  date: LocalDate;
  time: string;
  /** 사진에 GPS가 없어 자리만 잡았어요 */
  approx: boolean;
  lat: number;
  lng: number;
  /** 같은 묶음 표시 (첫 사진 id) */
  group: string;
}

/**
 * 시각 없는 사진(올린 순서) → 엔진 입력과 정한 값.
 * inputs는 올린 순서 그대로, 촬영 시각이 없는 사진만이에요. days가 비면 아무것도 하지 않아요.
 */
export function sequenceInputs(inputs: readonly FlowPhotoInput[], features: ReadonlyMap<string, PhotoFeature>, days: readonly LocalDate[], point: SequencePoint): { inputs: FlowPhotoInput[]; placed: Map<string, SequencedPhoto> } {
  const placed = new Map<string, SequencedPhoto>();
  if (days.length === 0 || inputs.length === 0) return { inputs: [...inputs], placed };
  const byId = new Map(inputs.map((input) => [input.id, input]));
  const groups = groupBySimilarity(
    inputs.map((input) => input.id),
    features,
  );
  const groupDays = spreadGroupsOverDays(groups, days);
  const perDay = new Map<LocalDate, number[]>();
  groupDays.forEach((day, index) => perDay.set(day, [...(perDay.get(day) ?? []), index]));
  const out: FlowPhotoInput[] = [];
  groups.forEach((group, index) => {
    const day = groupDays[index] as LocalDate;
    const siblings = perDay.get(day) as number[];
    const base = spreadTime(siblings.indexOf(index), siblings.length);
    const baseMinutes = Number(base.slice(0, 2)) * 60 + Number(base.slice(3, 5));
    const key = group[0] as string;
    group.forEach((id, at) => {
      const input = byId.get(id) as FlowPhotoInput;
      const minutes = Math.min(23 * 60 + 59, baseMinutes + at);
      const time = `${pad(Math.floor(minutes / 60))}:${pad(minutes % 60)}`;
      const hasGps = input.lat !== undefined && input.lng !== undefined;
      const lat = hasGps ? (input.lat as number) : point.lat;
      const lng = hasGps ? (input.lng as number) : point.lng;
      placed.set(id, { date: day, time, approx: !hasGps, lat, lng, group: key });
      // 기기·시간대 칸은 빼요: 정한 시각이 기기 시계 보정으로 밀리지 않게
      out.push({
        id,
        takenAt: `${day}T${time}:00`,
        lat,
        lng,
        ...(hasGps ? {} : { approx: true }),
        saved: { day, stopId: `seq~${key}` },
      });
    });
  });
  return { inputs: out, placed };
}
