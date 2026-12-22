/**
 * 사진 흐름 — 하루 사진을 "머문 곳"으로 묶고 담은 장소와 맞춰 봐요 (순수 함수).
 *
 * 묶는 규칙 (시각 순으로 정렬된 그날 사진):
 * - 반경은 그날 사진 간격에 맞춰 150~400m: 사진 사이 이동(100m 넘는 걸음) 중 가장 짧은 거리의 절반.
 *   도심처럼 촘촘하면 작게, 자연·교외처럼 띄엄띄엄하면 크게. 이동이 거의 없으면 250m.
 * - 위치 있는 사진이 묶음 중심에서 반경 안이고 앞 사진과 60분 안이면 같은 곳이에요.
 * - GPS 튐: 한 장만 멀리 찍히고(A-B-A) 앞뒤가 같은 곳이며 30분 안에 돌아오면 B는 A에 넣어요(중심 계산에서는 빼요).
 * - 넓은 곳(공원·고궁·시장): 쉬엄쉬엄 걸으며 이어 찍은 묶음(15분·250m 안, 아주 느리면 400m)은 한 곳으로 합쳐요. 중심에서 600m까지.
 *   둘 다 오래(20분 넘게) 머문 곳이거나 서로 다른 담은 장소와 맞으면 합치지 않아요.
 * - 같은 곳 묶음이 다른 곳 없이 이어지면(3시간 안) 하나로 합쳐요 (오래 머물며 띄엄띄엄 찍은 경우).
 * - 위치 없는 사진은 앞뒤 위치 사진이 **같은 머문 곳**이고 둘 다 30분 안일 때만 그곳에 넣고, 아니면 날짜에만 둬요.
 * 장소 맞추기는 matchPhoto와 같은 규칙: 기준 거리 안 담은 장소가 하나면 그곳, 여럿이면 그중 시각까지 맞는 곳이 하나일 때만,
 * 아니면 고르지 않고 질문으로 남겨요.
 */
import type { LocalDate } from './date';
import { haversineKm } from './geo';
import type { MatchThresholds } from './photoMatch';
import type { FlowTrip, ResolvedPhoto } from './photoFlow';

export const RADIUS_MIN_M = 150;
export const RADIUS_MAX_M = 400;
export const RADIUS_DEFAULT_M = 250;
export const STOP_GAP_MIN = 60;
export const JITTER_SPAN_MIN = 30;
export const SAME_PLACE_MERGE_MIN = 180;
export const NO_GPS_GAP_MIN = 30;
/** 둘러보며 걷기: 앞 묶음 끝 → 뒤 묶음 처음의 시간·거리, 합친 곳의 크기, "오래 머문 곳" 기준 */
export const STROLL_GAP_MIN = 15;
export const STROLL_STEP_M = 250;
/** 그보다 멀어도 이 거리 안이고, 다음 곳으로 걸어가는 속도(분당 70m쯤)보다 훨씬 느리면 둘러본 거예요 */
export const STROLL_FAR_M = 400;
export const STROLL_SLOW_M_PER_MIN = 40;
/** 사진 3장 넘게 이 반경 안에만 모여 있으면 "한 자리"예요 (둘러보는 중이 아니에요) */
export const SPOT_RADIUS_M = 80;
export const STROLL_REACH_M = 600;
export const STROLL_DWELL_MIN = 20;
const MOVE_STEP_M = 100;
const MINUTE = 60_000;

export type DayPhoto = ResolvedPhoto & { instant: number; local: NonNullable<ResolvedPhoto['local']> };

export interface StopCluster {
  photos: DayPhoto[];
  /** 중심 계산에 쓴 위치 (튄 사진은 빼요) */
  points: { lat: number; lng: number }[];
  /** 튄 위치라 같은 곳으로 본 사진 */
  jitterIds: string[];
  /** 위치가 없어 앞뒤 사진으로 넣은 사진 */
  inferredIds: string[];
  center: { lat: number; lng: number };
  /** 둘러보며 걸은 넓은 곳으로 합쳤는지 */
  wide?: boolean;
}

const hasGps = (photo: ResolvedPhoto): photo is DayPhoto & { lat: number; lng: number } => typeof photo.lat === 'number' && typeof photo.lng === 'number';
const meters = (a: { lat: number; lng: number }, b: { lat: number; lng: number }) => haversineKm(a, b) * 1000;

function centroid(points: readonly { lat: number; lng: number }[]): { lat: number; lng: number } {
  let lat = 0;
  let lng = 0;
  for (const point of points) {
    lat += point.lat;
    lng += point.lng;
  }
  return { lat: lat / points.length, lng: lng / points.length };
}

/** 그날 반경(m) */
export function adaptiveRadius(photos: readonly DayPhoto[]): number {
  // 짐작한 위치는 진짜 이동이 아니라서 간격 계산에서 빼요
  const located = photos.filter(hasGps).filter((photo) => !photo.guess);
  const steps: number[] = [];
  for (let i = 1; i < located.length; i += 1) {
    const step = meters(located[i - 1] as DayPhoto & { lat: number; lng: number }, located[i] as DayPhoto & { lat: number; lng: number });
    if (step > MOVE_STEP_M) steps.push(step);
  }
  if (steps.length < 2) return RADIUS_DEFAULT_M;
  steps.sort((a, b) => a - b);
  // 가장 가까운 두 머문 곳도 나뉘도록 가장 짧은 이동 거리를 봐요 (흔들림이 크면 150m로 조심스럽게)
  return Math.round(Math.min(RADIUS_MAX_M, Math.max(RADIUS_MIN_M, (steps[0] as number) / 2)));
}

interface Draft {
  photos: DayPhoto[];
  /** 진짜 GPS 위치 */
  points: { lat: number; lng: number }[];
  /** 짐작한 위치 (진짜 위치가 없을 때만 중심에 써요) */
  guesses: { lat: number; lng: number }[];
  jitterIds: string[];
  start: number;
  end: number;
  wide?: boolean;
}

const draftPoints = (draft: Draft) => (draft.points.length > 0 ? draft.points : draft.guesses);
const draftCenter = (draft: Draft) => centroid(draftPoints(draft));

function mergeDrafts(a: Draft, b: Draft, jitter?: Draft): Draft {
  return {
    photos: [...a.photos, ...(jitter?.photos ?? []), ...b.photos],
    points: [...a.points, ...b.points],
    guesses: [...a.guesses, ...b.guesses],
    jitterIds: [...a.jitterIds, ...(jitter ? jitter.photos.map((photo) => photo.id) : []), ...b.jitterIds],
    start: a.start,
    end: b.end,
    ...(a.wide || b.wide ? { wide: true } : {}),
  };
}

/** 걸으며 둘러본 한 곳으로 봐도 되는 두 묶음인지 */
function strolled(a: Draft, b: Draft, placeNear?: (center: { lat: number; lng: number }) => string | undefined): boolean {
  if (b.start - a.end > STROLL_GAP_MIN * MINUTE) return false;
  const from = draftPoints(a).at(-1) as { lat: number; lng: number };
  const to = draftPoints(b)[0] as { lat: number; lng: number };
  const step = meters(from, to);
  const spot = (draft: Draft) => {
    const points = draftPoints(draft);
    const center = centroid(points);
    return !draft.wide && points.length >= 3 && points.every((point) => meters(center, point) <= SPOT_RADIUS_M);
  };
  const spots = Number(spot(a)) + Number(spot(b));
  if (spots === 2 || (spots === 1 && step > STROLL_STEP_M)) return false;
  if (step > STROLL_STEP_M && (step > STROLL_FAR_M || step / Math.max(1, (b.start - a.end) / MINUTE) > STROLL_SLOW_M_PER_MIN)) return false;
  const long = (draft: Draft) => !draft.wide && draft.end - draft.start >= STROLL_DWELL_MIN * MINUTE;
  if (long(a) && long(b)) return false;
  const placeA = placeNear?.(draftCenter(a));
  const placeB = placeNear?.(draftCenter(b));
  if (placeA && placeB && placeA !== placeB) return false;
  const all = [...draftPoints(a), ...draftPoints(b)];
  const center = centroid(all);
  return all.every((point) => meters(center, point) <= STROLL_REACH_M);
}

/**
 * 그날 사진(시각 순)을 머문 곳으로. 위치 없는 사진 중 넣지 못한 것은 dayOnly.
 * placeNear: 그 위치 기준 거리 안의 담은 장소 id (서로 다른 담은 장소를 한 곳으로 합치지 않게)
 */
export function clusterDay(photos: readonly DayPhoto[], placeNear?: (center: { lat: number; lng: number }) => string | undefined): { clusters: StopCluster[]; dayOnly: string[]; radius: number } {
  const radius = adaptiveRadius(photos);
  const located = photos.filter(hasGps);

  // 1) 차례로 묶기
  let drafts: Draft[] = [];
  for (const photo of located) {
    const last = drafts.at(-1);
    if (last && photo.instant - last.end <= STOP_GAP_MIN * MINUTE && meters(draftCenter(last), photo) <= radius) {
      last.photos.push(photo);
      (photo.guess ? last.guesses : last.points).push({ lat: photo.lat, lng: photo.lng });
      last.end = photo.instant;
      continue;
    }
    const point = [{ lat: photo.lat, lng: photo.lng }];
    drafts.push({ photos: [photo], points: photo.guess ? [] : point, guesses: photo.guess ? point : [], jitterIds: [], start: photo.instant, end: photo.instant });
  }

  // 2) GPS 튐 (A-B-A, B는 한 장, 30분 안)
  let changed = true;
  while (changed) {
    changed = false;
    for (let i = 1; i < drafts.length - 1; i += 1) {
      const prev = drafts[i - 1] as Draft;
      const mid = drafts[i] as Draft;
      const next = drafts[i + 1] as Draft;
      if (mid.photos.length !== 1 || mid.jitterIds.length > 0) continue;
      if (next.start - prev.end > JITTER_SPAN_MIN * MINUTE) continue;
      if (meters(draftCenter(prev), draftCenter(next)) > radius) continue;
      drafts = [...drafts.slice(0, i - 1), mergeDrafts(prev, next, mid), ...drafts.slice(i + 2)];
      changed = true;
      break;
    }
  }

  // 3) 걸으며 둘러본 넓은 곳 합치기
  const walked: Draft[] = [];
  for (const draft of drafts) {
    const last = walked.at(-1);
    if (last && strolled(last, draft, placeNear)) walked[walked.length - 1] = { ...mergeDrafts(last, draft), wide: true };
    else walked.push(draft);
  }

  // 4) 이어진 같은 곳 합치기 (3시간 안)
  const merged: Draft[] = [];
  for (const draft of walked) {
    const last = merged.at(-1);
    if (last && draft.start - last.end <= SAME_PLACE_MERGE_MIN * MINUTE && meters(draftCenter(last), draftCenter(draft)) <= radius) {
      merged[merged.length - 1] = mergeDrafts(last, draft);
      continue;
    }
    merged.push(draft);
  }

  // 5) 위치 없는 사진
  const clusterOf = new Map<string, number>();
  merged.forEach((draft, index) => draft.photos.forEach((photo) => clusterOf.set(photo.id, index)));
  const inferred: string[][] = merged.map(() => []);
  const extra: DayPhoto[][] = merged.map(() => []);
  const dayOnly: string[] = [];
  let prevGps: DayPhoto | undefined;
  const nextGpsAt: (DayPhoto | undefined)[] = new Array(photos.length);
  let upcoming: DayPhoto | undefined;
  for (let i = photos.length - 1; i >= 0; i -= 1) {
    const photo = photos[i] as DayPhoto;
    nextGpsAt[i] = upcoming;
    if (hasGps(photo)) upcoming = photo;
  }
  photos.forEach((photo, i) => {
    if (hasGps(photo)) {
      prevGps = photo;
      return;
    }
    const nextGps = nextGpsAt[i];
    const a = prevGps ? clusterOf.get(prevGps.id) : undefined;
    const b = nextGps ? clusterOf.get(nextGps.id) : undefined;
    const close = !!prevGps && !!nextGps && photo.instant - prevGps.instant <= NO_GPS_GAP_MIN * MINUTE && nextGps.instant - photo.instant <= NO_GPS_GAP_MIN * MINUTE;
    if (a !== undefined && a === b && close) {
      extra[a]?.push(photo);
      inferred[a]?.push(photo.id);
    } else {
      dayOnly.push(photo.id);
    }
  });

  // 받은 순서(시각 → 올린 순서)를 그대로 지켜요
  const positionOf = new Map(photos.map((photo, index) => [photo.id, index]));
  const clusters = merged.map((draft, index): StopCluster => {
    const all = [...draft.photos, ...(extra[index] ?? [])].sort((x, y) => (positionOf.get(x.id) as number) - (positionOf.get(y.id) as number));
    return { photos: all, points: draftPoints(draft), jitterIds: draft.jitterIds, inferredIds: inferred[index] ?? [], center: draftCenter(draft), ...(draft.wide ? { wide: true } : {}) };
  });
  return { clusters, dayOnly, radius };
}

// ───────────────────────── 장소 맞추기 ─────────────────────────

export interface PlaceCandidate {
  id: string;
  name: string;
  meters: number;
}

export type StopPlaceMatch =
  | { status: 'matched'; place: PlaceCandidate; byTime: boolean }
  | { status: 'ambiguous'; candidates: PlaceCandidate[] }
  | { status: 'none' };

const toMinutes = (time: string | undefined): number | undefined => {
  if (!time || !/^\d{2}:\d{2}$/.test(time)) return undefined;
  return Number(time.slice(0, 2)) * 60 + Number(time.slice(3, 5));
};

/** 두 구간 사이 간격(분), 겹치면 0 */
function intervalGap(aStart: number, aEnd: number, bStart: number, bEnd: number): number {
  if (aEnd < bStart) return bStart - aEnd;
  if (bEnd < aStart) return aStart - bEnd;
  return 0;
}

export function matchStopPlace(
  center: { lat: number; lng: number },
  date: LocalDate,
  start: string,
  end: string,
  trip: FlowTrip | null,
  thresholds: MatchThresholds,
  /** 넓은 곳이면 그 안의 사진 위치들: 장소가 중심에서 멀어도 어느 사진 하나와 가까우면 후보예요 */
  points?: readonly { lat: number; lng: number }[],
): StopPlaceMatch {
  if (!trip) return { status: 'none' };
  const radius = Math.max(1, thresholds.distanceMeters);
  const window = Math.max(1, thresholds.minutes);
  const near: PlaceCandidate[] = [];
  for (const place of trip.places) {
    if (typeof place.lat !== 'number' || typeof place.lng !== 'number') continue;
    const at = { lat: place.lat, lng: place.lng };
    const distance = Math.round(Math.min(meters(center, at), ...(points ?? []).map((point) => meters(point, at))));
    if (distance <= radius) near.push({ id: place.id, name: place.name, meters: distance });
  }
  near.sort((a, b) => a.meters - b.meters || a.name.localeCompare(b.name) || a.id.localeCompare(b.id));
  const [only] = near;
  if (!only) return { status: 'none' };
  if (near.length === 1) return { status: 'matched', place: only, byTime: false };
  const s = toMinutes(start) ?? 0;
  const e = Math.max(s, toMinutes(end) ?? s);
  const timed = near.filter((candidate) => {
    const items = trip.schedule.filter((item) => item.date === date && item.placeId === candidate.id);
    const visits = trip.visits.filter((visit) => visit.date === date && visit.placeId === candidate.id);
    return (
      items.some((item) => {
        const a = toMinutes(item.start);
        const b = toMinutes(item.end);
        return a !== undefined && b !== undefined && intervalGap(s, e, a, Math.max(a, b)) <= window;
      }) ||
      visits.some((visit) => {
        const at = toMinutes(visit.time);
        return at !== undefined && intervalGap(s, e, at, at) <= window;
      })
    );
  });
  const [single] = timed;
  if (timed.length === 1 && single) return { status: 'matched', place: single, byTime: true };
  return { status: 'ambiguous', candidates: near };
}
