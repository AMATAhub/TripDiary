/**
 * 위치 없는 사진을 시간으로만 놓기 (순수 함수, React 없음).
 * 위치(GPS)가 없어 머문 곳에 넣지 못한 사진(dayOnlyPhotoIds)을 촬영 시각 순으로 줄 세우고,
 * 앞 사진과 STOP_GAP_MIN(60분)보다 멀면 새 묶음으로 나눠요. 화면은 묶음을 머문 곳 사이 그 시각 자리에 끼워 보여 줘요.
 * 장소는 추측하지 않아요 — 시간만 봐요.
 */
import type { FlowDay, FlowStop, TripFlow } from '@/domain/photoFlow';
import { STOP_GAP_MIN } from '@/domain/photoFlowStops';

export interface TimeOnlyGroup {
  /** 묶음 첫 사진 id (React key) */
  id: string;
  photoIds: string[];
  /** 현지 시각 "14:00", 한 장이거나 같은 분이면 끝과 같아요 */
  start: string;
  end: string;
  /** 정렬용 첫 사진 순간 (epoch ms) */
  instant: number;
}

export type TimelineEntry = { kind: 'stop'; stop: FlowStop; index: number } | { kind: 'time'; group: TimeOnlyGroup };

const MINUTE = 60_000;

/** 그날 위치 없는 사진을 시각 순 묶음으로 (시각을 모르는 사진은 빼요 — 흐름에서 이미 "촬영 시각 없음"으로 따로 보여요) */
export function timeOnlyGroups(day: FlowDay, flow: TripFlow): TimeOnlyGroup[] {
  const byId = new Map(flow.resolved.map((photo) => [photo.id, photo]));
  const photos = day.dayOnlyPhotoIds
    .map((id) => byId.get(id))
    .filter((photo): photo is NonNullable<typeof photo> & { instant: number; local: NonNullable<NonNullable<typeof photo>['local']> } => !!photo && photo.instant !== undefined && !!photo.local)
    .sort((a, b) => a.instant - b.instant || a.id.localeCompare(b.id));
  const groups: TimeOnlyGroup[] = [];
  let lastInstant = -Infinity;
  for (const photo of photos) {
    const current = groups.at(-1);
    if (current && photo.instant - lastInstant <= STOP_GAP_MIN * MINUTE) {
      current.photoIds.push(photo.id);
      current.end = photo.local.time;
    } else {
      groups.push({ id: photo.id, photoIds: [photo.id], start: photo.local.time, end: photo.local.time, instant: photo.instant });
    }
    lastInstant = photo.instant;
  }
  return groups;
}

/** 위치 없는 사진 중 시각을 몰라 묶음에 넣지 못한 것 */
export function untimedDayOnly(day: FlowDay, groups: readonly TimeOnlyGroup[]): string[] {
  const grouped = new Set(groups.flatMap((group) => group.photoIds));
  return day.dayOnlyPhotoIds.filter((id) => !grouped.has(id));
}

/** 머문 곳과 위치 없는 사진 묶음을 시각 순으로 한 줄에 (머문 곳 번호는 그대로) */
export function dayTimeline(day: FlowDay, flow: TripFlow, groups: readonly TimeOnlyGroup[]): TimelineEntry[] {
  const byId = new Map(flow.resolved.map((photo) => [photo.id, photo]));
  const stopInstant = (stop: FlowStop) => Math.min(...stop.photoIds.map((id) => byId.get(id)?.instant ?? Infinity));
  // 머문 곳끼리의 순서는 엔진 순서를 지켜요: 위치 없는 묶음만 그 시각 자리로 끼워요
  const stops = day.stops.map((stop, index) => ({ stop, index, at: stopInstant(stop) }));
  const out: TimelineEntry[] = [];
  let t = 0;
  for (const { stop, index, at } of stops) {
    for (let group = groups[t]; group && group.instant < at; group = groups[++t]) out.push({ kind: 'time', group });
    out.push({ kind: 'stop', stop, index });
  }
  for (let group = groups[t]; group; group = groups[++t]) out.push({ kind: 'time', group });
  return out;
}
