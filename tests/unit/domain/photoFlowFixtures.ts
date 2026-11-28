/**
 * 사진 흐름 시나리오용 가짜 사진 만들기 (정답 일정 → 사진 EXIF 값).
 * 시간대 계산은 엔진과 따로, 서머타임 없는 고정 offset 표로 해요(엔진 코드를 그대로 믿지 않으려고).
 */
import type { FlowPhotoInput } from '@/domain/photoFlow';

export const FIXED_OFFSET_MIN: Record<string, number> = { 'Asia/Tokyo': 540, 'Asia/Seoul': 540, 'Asia/Bangkok': 420 };

export interface TruthStop {
  key: string;
  /** 현지 날짜·시작 시각 */
  date: string;
  start: string;
  minutes: number;
  photos: number;
  lat: number;
  lng: number;
  tz: keyof typeof FIXED_OFFSET_MIN | string;
  /** 이 머문 곳 사진의 시각 근거 (기본은 옵션의 source) */
  source?: PhotoSource;
}

export type PhotoSource = 'offset' | 'gps-utc' | 'wall';

export interface GenerateOptions {
  seed: number;
  source?: PhotoSource;
  device?: string;
  /** 기기 시계가 이만큼(분) 빠름 — 벽시계에만 더해져요 */
  clockShiftMin?: number;
  gpsMissingRate?: number;
  /** 위치 흔들림(m, 균등) */
  jitterM?: number;
  /** 한 장만 멀리 튀는 사진 비율 (300~900m) */
  outlierRate?: number;
  idPrefix?: string;
}

export interface Generated {
  photos: FlowPhotoInput[];
  /** 사진 id → 정답 머문 곳 key */
  truth: Map<string, string>;
  /** 사진 id → 정답 순간 */
  instants: Map<string, number>;
  outliers: Set<string>;
  noGps: Set<string>;
}

/** 시드 고정 난수 (mulberry32) */
export function rng(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const pad2 = (n: number) => String(n).padStart(2, '0');

/** 순간을 고정 offset(분)의 벽시계 YYYY-MM-DDTHH:mm:ss로 */
export function wallOf(instant: number, offsetMin: number): string {
  return new Date(instant + offsetMin * 60_000).toISOString().slice(0, 19);
}

const offsetText = (minutes: number) => `${minutes < 0 ? '-' : '+'}${pad2(Math.floor(Math.abs(minutes) / 60))}:${pad2(Math.abs(minutes) % 60)}`;

/** 위도·경도를 m만큼 옮겨요 */
export function moveBy(lat: number, lng: number, northM: number, eastM: number): { lat: number; lng: number } {
  return { lat: lat + northM / 111_320, lng: lng + eastM / (111_320 * Math.cos((lat * Math.PI) / 180)) };
}

export function generatePhotos(stops: readonly TruthStop[], options: GenerateOptions): Generated {
  const random = rng(options.seed);
  const out: Generated = { photos: [], truth: new Map(), instants: new Map(), outliers: new Set(), noGps: new Set() };
  const prefix = options.idPrefix ?? 'p';
  let n = 0;
  for (const stop of stops) {
    const offset = FIXED_OFFSET_MIN[stop.tz];
    if (offset === undefined) throw new Error(`고정 offset 표에 없는 시간대: ${stop.tz}`);
    const startInstant = Date.parse(`${stop.date}T${stop.start}:00Z`) - offset * 60_000;
    const spacing = stop.minutes / stop.photos;
    const keepGps = Math.floor(stop.photos / 2);
    let lastOutlier = -2;
    // 머문 곳마다 가운데 사진 한 장은 위치를 남겨요 (위치 없는 사진만 있는 곳은 정답에서도 알 수 없어요)
    const missingAt = Array.from({ length: stop.photos }, (_, i) => i !== keepGps && random() < (options.gpsMissingRate ?? 0));
    for (let i = 0; i < stop.photos; i += 1) {
      const id = `${prefix}${String(++n).padStart(4, '0')}`;
      const instant = Math.round(startInstant + (i + 0.5) * spacing * 60_000 + (random() - 0.5) * Math.min(2, spacing / 3) * 60_000);
      const source = stop.source ?? options.source ?? 'offset';
      const wall = wallOf(instant + (options.clockShiftMin ?? 0) * 60_000, offset);
      const photo: FlowPhotoInput = { id, takenAt: source === 'gps-utc' ? undefined : wall };
      if (source === 'offset') photo.offset = offsetText(offset);
      if (source === 'gps-utc') photo.gpsUtc = `${new Date(instant).toISOString().slice(0, 19)}Z`;
      if (options.device) photo.device = options.device;
      const missing = missingAt[i] as boolean;
      // 튀는 사진은 앞뒤에 같은 곳 위치 사진이 바로 붙어 있을 때만 (머문 곳 끝에서 튄 한 장은 정답에서도 따로 간 곳과 구별할 수 없어요)
      const outlierAllowed = i > 0 && i < stop.photos - 1 && i - lastOutlier > 1 && spacing * 2 <= 25 && !missing && !missingAt[i - 1] && !missingAt[i + 1];
      if (!missing) {
        const jitter = options.jitterM ?? 25;
        let point = moveBy(stop.lat, stop.lng, (random() - 0.5) * 2 * jitter, (random() - 0.5) * 2 * jitter);
        if (outlierAllowed && random() < (options.outlierRate ?? 0)) {
          const distance = 300 + random() * 600;
          const angle = random() * Math.PI * 2;
          point = moveBy(stop.lat, stop.lng, Math.sin(angle) * distance, Math.cos(angle) * distance);
          out.outliers.add(id);
          lastOutlier = i;
        }
        photo.lat = Math.round(point.lat * 1e6) / 1e6;
        photo.lng = Math.round(point.lng * 1e6) / 1e6;
      } else {
        out.noGps.add(id);
      }
      out.photos.push(photo);
      out.truth.set(id, stop.key);
      out.instants.set(id, instant);
    }
  }
  return out;
}

/** 정답 일정을 날짜별 key 목록으로 */
export function truthDays(stops: readonly TruthStop[]): { date: string; keys: string[] }[] {
  const days: { date: string; keys: string[] }[] = [];
  for (const stop of stops) {
    const last = days.at(-1);
    if (last && last.date === stop.date) last.keys.push(stop.key);
    else days.push({ date: stop.date, keys: [stop.key] });
  }
  return days;
}

/** 결정적으로 섞기 (입력 순서가 결과를 바꾸지 않는지 보려고) */
export function shuffled<T>(list: readonly T[], seed: number): T[] {
  const random = rng(seed);
  const copy = [...list];
  for (let i = copy.length - 1; i > 0; i -= 1) {
    const j = Math.floor(random() * (i + 1));
    [copy[i], copy[j]] = [copy[j] as T, copy[i] as T];
  }
  return copy;
}
