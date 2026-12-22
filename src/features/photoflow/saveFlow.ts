/**
 * 흐름 저장: 저장 계획(flowEdit.buildSavePlan)대로 사진을 한 장씩 저장하고, 사진이 한 장이라도 저장된 머문 곳만 방문 기록을 넣어요.
 * 새 여행이면(사진으로 여행 만들기) 여행을 먼저 만들어요. 돌려주는 undo()로 이번에 넣은 것만 되돌려요.
 * store.addPhoto는 저장에 실패해도 던지지 않고 되돌리기만 해서, 끝난 뒤 저장소에 정말 남았는지 확인해 실패로 세요.
 */
import type { LocalDate } from '@/domain/date';
import { type PhotoMeta, type PhotoRoutePin, type Trip, type Visit, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { photoPlatform, yieldToUi } from '@/platform/photos';
import type { useStore } from '@/data/hooks';
import type { ResolvedPhoto } from '@/domain/photoFlow';
import type { SequencedPhoto } from '@/domain/photoSequence';
import type { PlannedPhoto, SavePlan } from './flowEdit';
import type { FlowItem } from './useFlowSession';

type Store = ReturnType<typeof useStore>;

export interface SaveResult {
  tripId: string;
  photoIds: string[];
  visitIds: string[];
  dates: LocalDate[];
  failed: number;
  createdTrip: boolean;
  undo: () => void;
}

/** 추정으로 놓은 사진의 추정 위치: 확인한 장소가 있으면 그 장소 좌표로, 모르면 자리만 */
function pinOf(placed: SequencedPhoto, planned: PlannedPhoto, trip: Trip, chosenDay: boolean): PhotoRoutePin {
  const common = { ...(placed.timed ? {} : { time: placed.time }), source: 'auto' as const, ...(planned.moved || (chosenDay && !placed.timed) ? { fixed: true } : {}) };
  const place = placed.approx && planned.placeId ? trip.places.find((item) => item.id === planned.placeId) : undefined;
  if (place?.lat !== undefined && place.lng !== undefined) return { lat: place.lat, lng: place.lng, placeId: place.id, ...common };
  const point = placed.lat !== undefined && placed.lng !== undefined ? { lat: placed.lat, lng: placed.lng } : undefined;
  return { ...point, ...(place ? { placeId: place.id } : {}), ...(placed.approx || !point ? { approx: true } : {}), ...common };
}

/** 먼저 올린 묶음에 이어진 머문 곳은 그 묶음의 id로 저장해요 (다이어리에서 한 곳으로 보이게). 나누거나 다른 날로 옮긴 곳은 새 곳이에요 */
function joinedStops(plan: SavePlan, sequenced: ReadonlyMap<string, SequencedPhoto> | undefined): Map<string, string> {
  const out = new Map<string, string>();
  const used = new Set<string>();
  for (const { id, date, stopId } of plan.photos) {
    const placed = sequenced?.get(id);
    if (!stopId || !placed?.joins || !placed.stopId || used.has(placed.stopId)) continue;
    used.add(placed.stopId);
    if (placed.date === date && !out.has(stopId)) out.set(stopId, placed.stopId);
  }
  return out;
}

export async function saveFlow({ store, trip, newTrip, plan, items, resolved, sequenced, chosenDay = false, moved, onProgress }: {
  store: Store;
  /** 사진을 담을 여행 (newTrip이 있으면 무시) */
  trip: Trip | null;
  /** 새로 만들 여행 */
  newTrip?: Trip;
  plan: SavePlan;
  items: readonly FlowItem[];
  /** 엔진이 정한 순간·시각 근거 (사진 메타에 함께 남겨요) */
  resolved: readonly ResolvedPhoto[];
  /**
   * 시각이나 위치를 추정해 놓은 사진: 정한 시각·자리는 사실이 아니라 추정이라 instant로 남기지 않고
   * 추정 위치(routePin, source auto)로 남겨요. 다이어리 사진 동선이 같은 모양으로 다시 그려요.
   */
  sequenced?: ReadonlyMap<string, SequencedPhoto>;
  /** 시각 없는 사진을 놓을 날을 사용자가 골랐는지 (그 날에 고정해요) */
  chosenDay?: boolean;
  /** 함께 다시 나눈 먼저 올린 사진의 새 날짜·시각 (되돌리면 원래대로) */
  moved?: ReadonlyMap<string, { date: LocalDate; time: string }>;
  onProgress: (done: number) => void;
}): Promise<SaveResult> {
  const stamp = getNow().toISOString();
  const visitIds = new Map(plan.visits.map((visit) => [visit.key, newId('vs')]));
  // 방문 기록은 사진이 한 장이라도 저장된 머문 곳만 넣어요 (모든 사진이 실패한 곳의 기록을 남기지 않아요)
  const visitByKey = new Map<string, Visit>(plan.visits.map((visit) => [visit.key, {
    id: visitIds.get(visit.key) as string,
    date: visit.date,
    title: visit.title.slice(0, 80),
    memo: '',
    updatedAt: stamp,
    ...(visit.time ? { time: visit.time } : {}),
    ...(visit.placeId ? { placeId: visit.placeId } : {}),
  }]));
  const created = new Set<string>();

  let target: Trip;
  if (newTrip) target = store.putTrip(newTrip);
  else if (trip) target = trip;
  else throw new Error('사진을 담을 여행이 없어요');

  const byId = new Map(items.map((item) => [item.id, item]));
  const timeOf = new Map(resolved.map((photo) => [photo.id, photo]));
  const joined = joinedStops(plan, sequenced);
  const photoIds: string[] = [];
  const dates = new Set<LocalDate>();
  /** 사진이 한 장이라도 저장된 새 방문 기록 */
  const savedVisitKeys = new Set<string>();
  let failed = 0;
  for (let index = 0; index < plan.photos.length; index += 1) {
    const planned = plan.photos[index] as SavePlan['photos'][number];
    const photo = byId.get(planned.id)?.photo;
    try {
      if (!photo) throw new Error('분석한 사진이 없어요');
      const rendition = await photoPlatform.render(photo.file);
      const visitId = planned.visit ? ('id' in planned.visit ? planned.visit.id : visitIds.get(planned.visit.key)) : undefined;
      const placed = sequenced?.get(planned.id);
      // 위치만 모르는 사진은 촬영 시각이 사실이라 그대로 남겨요
      const time = placed && !placed.timed ? undefined : timeOf.get(planned.id);
      const meta: PhotoMeta = {
        // 분석할 때 정한 id 그대로 (엔진의 머문 곳 id와 이어져요)
        id: planned.id,
        tripId: target.id,
        fileName: photo.fileName.slice(0, 200),
        takenAt: photo.facts.takenAt,
        offset: photo.facts.offset,
        lat: photo.facts.lat,
        lng: photo.facts.lng,
        date: planned.date,
        placeId: planned.placeId,
        visitId,
        linkSource: planned.linkSource,
        ...(planned.evidence && planned.evidence.length > 0 ? { evidence: planned.evidence } : {}),
        width: rendition.width,
        height: rendition.height,
        size: rendition.full.size,
        hash: photo.hash,
        ...(photo.facts.gpsUtc ? { gpsUtc: photo.facts.gpsUtc } : {}),
        // 기기 이름은 시각을 다시 정할 때만 필요해요 → 순간을 정한 사진에는 남기지 않아요
        ...(photo.facts.device && time?.instant === undefined ? { device: photo.facts.device } : {}),
        ...(time?.instant !== undefined ? { instant: Math.round(time.instant) } : {}),
        ...(time && time.timeSource !== 'none' ? { timeSource: time.timeSource } : {}),
        ...(time?.local?.timezone ? { localTimezone: time.local.timezone } : {}),
        ...(planned.stopId ? { stopId: joined.get(planned.stopId) ?? planned.stopId } : {}),
        ...(placed ? { routePin: pinOf(placed, planned, target, chosenDay) } : {}),
        createdAt: getNow().toISOString(),
      };
      await store.addPhoto(meta, { full: rendition.full, thumb: rendition.thumb });
      // 저장에 실패하면 addPhoto는 조용히 되돌려요 → 정말 남았는지 봐요
      if (!store.getState().photos.some((item) => item.id === meta.id)) throw new Error('사진을 저장하지 못했어요');
      photoIds.push(meta.id);
      dates.add(planned.date);
      // 그 머문 곳의 첫 사진이 저장되면 방문 기록을 넣어요 (중간에 앱이 닫혀도 사진이 가리키는 기록만 남아요)
      if (planned.visit && 'key' in planned.visit && !savedVisitKeys.has(planned.visit.key)) {
        const visit = visitByKey.get(planned.visit.key);
        savedVisitKeys.add(planned.visit.key);
        if (visit) {
          store.updateTrip(target.id, (current) => ({ ...current, visits: [...current.visits, visit], updatedAt: getNow().toISOString() }));
          created.add(visit.id);
        }
      }
    } catch {
      failed += 1;
    }
    onProgress(index + 1);
    await yieldToUi();
  }

  // 새 사진이 하나라도 저장됐으면 먼저 올린 사진도 새 자리로 (순서가 이어지게). 이번 사진을 한 날 것만 담았으면 그대로 둬요
  const before: PhotoMeta[] = [];
  if (photoIds.length > 0 && moved && plan.skipped.otherDays === 0) {
    for (const [id, at] of moved) {
      const photo = store.getState().photos.find((item) => item.id === id);
      if (!photo?.routePin || (photo.date === at.date && photo.routePin.time === at.time)) continue;
      try {
        store.updatePhoto(id, { date: at.date, routePin: { ...photo.routePin, time: at.time } });
        before.push(photo);
      } catch {
        /* 이 사진만 원래 자리에 남아요 */
      }
    }
  }

  const tripId = target.id;
  const undo = () => {
    store.removePhotos(photoIds, 0);
    for (const photo of before) store.updatePhoto(photo.id, { date: photo.date, routePin: photo.routePin });
    if (newTrip) {
      store.removeTrip(tripId);
      return;
    }
    if (created.size > 0) store.updateTrip(tripId, (current) => ({ ...current, visits: current.visits.filter((visit) => !created.has(visit.id)) }));
  };
  return { tripId, photoIds, visitIds: [...created], dates: [...dates].sort(), failed, createdTrip: !!newTrip, undo };
}

/** 저장을 마친 뒤 알릴 말: 되돌리기(무엇이든 만들었을 때)와 실패 안내 */
export function saveMessages(result: Pick<SaveResult, 'photoIds' | 'visitIds' | 'failed' | 'createdTrip'>): { undo?: string; error?: string } {
  const saved = result.photoIds.length;
  const visits = result.visitIds.length > 0 ? ` 방문 기록 ${result.visitIds.length}개를 남겼어요.` : '';
  let undo: string | undefined;
  if (result.createdTrip) undo = saved > 0 ? `여행을 만들고 사진 ${saved}장으로 흐름을 채웠어요.${visits}` : '여행을 만들었어요.';
  else if (saved > 0 || result.visitIds.length > 0) undo = `사진 ${saved}장으로 흐름을 채웠어요.${visits} 예정 시간은 바꾸지 않았어요.`;
  const error = result.failed > 0 ? (saved > 0 ? `사진 ${result.failed}장은 저장하지 못했어요. 나머지 사진은 저장했어요.` : `사진 ${result.failed}장을 저장하지 못했어요. 이전 기록은 그대로예요.`) : undefined;
  return { ...(undo ? { undo } : {}), ...(error ? { error } : {}) };
}
