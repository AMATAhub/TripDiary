/**
 * 흐름 저장: 저장 계획(flowEdit.buildSavePlan)대로 방문 기록을 넣고 사진을 한 장씩 저장해요.
 * 새 여행이면(사진으로 여행 만들기) 여행을 먼저 만들어요. 돌려주는 undo()로 이번에 넣은 것만 되돌려요.
 */
import type { LocalDate } from '@/domain/date';
import { type PhotoMeta, type Trip, type Visit, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { photoPlatform, yieldToUi } from '@/platform/photos';
import type { useStore } from '@/data/hooks';
import type { ResolvedPhoto } from '@/domain/photoFlow';
import type { SavePlan } from './flowEdit';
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

export async function saveFlow({ store, trip, newTrip, plan, items, resolved, onProgress }: {
  store: Store;
  /** 사진을 담을 여행 (newTrip이 있으면 무시) */
  trip: Trip | null;
  /** 새로 만들 여행 */
  newTrip?: Trip;
  plan: SavePlan;
  items: readonly FlowItem[];
  /** 엔진이 정한 순간·시각 근거 (사진 메타에 함께 남겨요) */
  resolved: readonly ResolvedPhoto[];
  onProgress: (done: number) => void;
}): Promise<SaveResult> {
  const stamp = getNow().toISOString();
  const visitIds = new Map(plan.visits.map((visit) => [visit.key, newId('vs')]));
  const newVisits: Visit[] = plan.visits.map((visit) => ({
    id: visitIds.get(visit.key) as string,
    date: visit.date,
    title: visit.title.slice(0, 80),
    memo: '',
    updatedAt: stamp,
    ...(visit.time ? { time: visit.time } : {}),
    ...(visit.placeId ? { placeId: visit.placeId } : {}),
  }));

  let target: Trip;
  if (newTrip) {
    target = store.putTrip({ ...newTrip, visits: [...newTrip.visits, ...newVisits] });
  } else if (trip) {
    target = newVisits.length > 0 ? (store.updateTrip(trip.id, (current) => ({ ...current, visits: [...current.visits, ...newVisits], updatedAt: stamp })) ?? trip) : trip;
  } else {
    throw new Error('사진을 담을 여행이 없어요');
  }

  const byId = new Map(items.map((item) => [item.id, item]));
  const timeOf = new Map(resolved.map((photo) => [photo.id, photo]));
  const photoIds: string[] = [];
  const dates = new Set<LocalDate>();
  let failed = 0;
  for (let index = 0; index < plan.photos.length; index += 1) {
    const planned = plan.photos[index] as SavePlan['photos'][number];
    const photo = byId.get(planned.id)?.photo;
    try {
      if (!photo) throw new Error('분석한 사진이 없어요');
      const rendition = await photoPlatform.render(photo.file);
      const visitId = planned.visit ? ('id' in planned.visit ? planned.visit.id : visitIds.get(planned.visit.key)) : undefined;
      const time = timeOf.get(planned.id);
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
        ...(photo.facts.device ? { device: photo.facts.device } : {}),
        ...(time?.instant !== undefined ? { instant: Math.round(time.instant) } : {}),
        ...(time && time.timeSource !== 'none' ? { timeSource: time.timeSource } : {}),
        ...(time?.local?.timezone ? { localTimezone: time.local.timezone } : {}),
        ...(planned.stopId ? { stopId: planned.stopId } : {}),
        createdAt: getNow().toISOString(),
      };
      await store.addPhoto(meta, { full: rendition.full, thumb: rendition.thumb });
      photoIds.push(meta.id);
      dates.add(planned.date);
    } catch {
      failed += 1;
    }
    onProgress(index + 1);
    await yieldToUi();
  }

  const created = new Set(newVisits.map((visit) => visit.id));
  const tripId = target.id;
  const undo = () => {
    store.removePhotos(photoIds, 0);
    if (newTrip) {
      store.removeTrip(tripId);
      return;
    }
    if (created.size > 0) store.updateTrip(tripId, (current) => ({ ...current, visits: current.visits.filter((visit) => !created.has(visit.id)) }));
  };
  return { tripId, photoIds, visitIds: [...created], dates: [...dates].sort(), failed, createdTrip: !!newTrip, undo };
}
