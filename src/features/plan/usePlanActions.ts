/**
 * 계획 화면의 저장 동작 모음. 모든 변경은 store.updateTrip(낙관적 저장)을 거치고,
 * 시각이 바뀐 다른 일정이 있으면 토스트로 알리고 되돌릴 수 있게 해요.
 */
import { useMemo } from 'react';
import { useStore } from '@/data/hooks';
import { type LocalDate, formatMonthDay } from '@/domain/date';
import {
  type AutoScheduleResult,
  type EditResult,
  addPlaceToSchedule,
  josa,
  moveItem,
  moveItemToDate,
  removeItem,
  reorderDay,
  setItemFixed,
  setItemTime,
  setItemTimeSource,
  setItemTravel,
} from '@/domain/schedule';
import type { Place, PlaceLocal, ScheduleItem, Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { type PlaceCandidate, candidateToPlace, isSaved } from '@/platform/places';
import { useToast } from '@/ui';
import { type LocalField, LOCAL_FIELD_LABEL, applyLocalField, clearLocalField, droppedByLangChange } from './localText';

const stamp = () => getNow().toISOString();

export function usePlanActions(tripId: string) {
  const store = useStore();
  const toast = useToast();

  return useMemo(() => {
    /** 일정 목록만 바꿔요. 실패하면 저장소가 되돌리고 알려요. */
    const update = (updater: (trip: Trip) => Trip) => {
      try {
        return store.updateTrip(tripId, updater);
      } catch {
        toast.error('바꾸지 못했어요. 이전 일정은 그대로예요.');
        return undefined;
      }
    };

    /** 특정 일정들을 이전 모습으로 되돌려요 (그 사이 다른 변경은 건드리지 않아요). */
    const restoreItems = (items: readonly ScheduleItem[], removeIds: readonly string[] = []) => {
      const map = new Map(items.map((item) => [item.id, item]));
      update((trip) => {
        const kept = trip.schedule.filter((item) => !removeIds.includes(item.id)).map((item) => map.get(item.id) ?? item);
        const missing = items.filter((item) => !kept.some((entry) => entry.id === item.id) && !removeIds.includes(item.id));
        return { ...trip, schedule: [...kept, ...missing] };
      });
    };

    /** 편집 결과를 적용하고, 다른 일정의 시각이 바뀌었으면 알려요. */
    const applyEdit = (compute: (trip: Trip) => EditResult, label: string, targetId?: string): boolean => {
      const current = store.getTrip(tripId);
      if (!current) return false;
      const result = compute(current);
      if (result.error) {
        toast.show({ message: result.error.message });
        return false;
      }
      const target = targetId ? current.schedule.find((item) => item.id === targetId) : undefined;
      update(() => result.trip);
      const others = result.changed.filter((item) => item.id !== targetId);
      if (others.length > 0) {
        const before = target ? [target, ...others] : others;
        toast.undo(`${label} 뒤 일정 ${others.length}개의 시각도 바꿨어요.`, () => restoreItems(before));
      }
      return true;
    };

    /** 현지어 번역 전체를 바꿔요(없애려면 undefined). local 키 자체를 넣거나 빼요. */
    const setLocal = (placeId: string, local: PlaceLocal | undefined) => {
      update((trip) => ({
        ...trip,
        places: trip.places.map((place) => {
          if (place.id !== placeId) return place;
          const next: Place = { ...place, updatedAt: stamp() };
          if (local) next.local = local;
          else delete next.local;
          return next;
        }),
      }));
    };

    return {
      update,
      restoreItems,
      setLocal,

      // ── 장소 ──
      addCandidate(candidate: PlaceCandidate): Place | null {
        const trip = store.getTrip(tripId);
        if (!trip) return null;
        const existing = isSaved(candidate, trip.places);
        if (existing) {
          toast.show({ message: '이미 담아둔 장소예요.' });
          return null;
        }
        const place = candidateToPlace(candidate, stamp());
        update((current) => ({ ...current, places: [...current.places, place] }));
        toast.show({ message: `${josa(place.name, '을/를')} 가고 싶은 곳에 담았어요.`, key: 'place-added', durationMs: 2500 });
        return place;
      },
      updatePlace(placeId: string, patch: Partial<Place>) {
        update((trip) => ({ ...trip, places: trip.places.map((place) => (place.id === placeId ? { ...place, ...patch, updatedAt: stamp() } : place)) }));
      },
      /** 번역 한 칸을 저장해요. 다른 언어로 저장해 이전 번역이 지워지면 되돌리기를 알려요. */
      saveLocalField(placeId: string, field: LocalField, lang: string, text: string, source: PlaceLocal['source']) {
        const place = store.getTrip(tripId)?.places.find((entry) => entry.id === placeId);
        if (!place) return;
        const previous = place.local;
        const dropped = droppedByLangChange(previous, lang, field);
        setLocal(placeId, applyLocalField(previous, field, lang, text, source, stamp()));
        if (dropped > 0) toast.undo(`다른 언어로 저장해서 이전 번역 ${dropped}칸을 지웠어요.`, () => setLocal(placeId, previous));
      },
      /** 번역 한 칸을 지워요. 한국어 원문은 그대로예요. */
      clearLocalField(placeId: string, field: LocalField) {
        const place = store.getTrip(tripId)?.places.find((entry) => entry.id === placeId);
        if (!place?.local) return;
        const previous = place.local;
        setLocal(placeId, clearLocalField(previous, field));
        toast.undo(`${LOCAL_FIELD_LABEL[field]} 번역을 지웠어요. 한국어 원문은 그대로예요.`, () => setLocal(placeId, previous));
      },
      removePlace(placeId: string) {
        const trip = store.getTrip(tripId);
        const place = trip?.places.find((entry) => entry.id === placeId);
        if (!trip || !place) return;
        const index = trip.places.indexOf(place);
        const items = trip.schedule.filter((item) => item.placeId === placeId);
        update((current) => ({ ...current, places: current.places.filter((entry) => entry.id !== placeId), schedule: current.schedule.filter((item) => item.placeId !== placeId) }));
        toast.undo(items.length > 0 ? `${josa(place.name, '와/과')} 그 일정 ${items.length}개를 지웠어요.` : `${josa(place.name, '을/를')} 지웠어요.`, () =>
          update((current) => {
            if (current.places.some((entry) => entry.id === placeId)) return current;
            const places = [...current.places];
            places.splice(Math.min(index, places.length), 0, place);
            return { ...current, places, schedule: [...current.schedule, ...items] };
          }),
        );
      },

      // ── 일정 ──
      addToSchedule(placeId: string, date: LocalDate) {
        const trip = store.getTrip(tripId);
        if (!trip) return;
        const result = addPlaceToSchedule(trip, placeId, date, { stamp: stamp() });
        if (result.error || !result.item) {
          toast.show({ message: result.error?.message ?? '일정에 넣지 못했어요.' });
          return;
        }
        const item = result.item;
        update(() => result.trip);
        const name = trip.places.find((place) => place.id === placeId)?.name ?? '장소';
        toast.undo(result.fits === false ? `${josa(name, '을/를')} ${formatMonthDay(item.date)} ${item.start}에 넣었어요. 빈 시간이 없어 겹치는지 확인해 주세요.` : `${josa(name, '을/를')} ${formatMonthDay(item.date)} ${item.start}에 넣었어요.`, () => restoreItems([], [item.id]));
      },
      removeItem(itemId: string, name: string) {
        const trip = store.getTrip(tripId);
        if (!trip) return;
        const result = removeItem(trip, itemId);
        if (!result.removed) return;
        const removed = result.removed;
        update(() => result.trip);
        toast.undo(`${name} 일정을 지웠어요. 담은 장소는 그대로예요.`, () => restoreItems([removed]));
      },
      moveItem: (itemId: string, direction: 'up' | 'down') => applyEdit((trip) => moveItem(trip, itemId, direction, { stamp: stamp() }), '순서를 바꾸면서', itemId),
      reorderDay: (date: LocalDate, ids: string[], movedId: string) => applyEdit((trip) => reorderDay(trip, date, ids, { stamp: stamp() }), '순서를 바꾸면서', movedId),
      moveToDate(itemId: string, date: LocalDate) {
        const before = store.getTrip(tripId)?.schedule.find((item) => item.id === itemId);
        const ok = applyEdit((trip) => moveItemToDate(trip, itemId, date, { stamp: stamp() }), '날짜를 옮기면서', itemId);
        const after = store.getTrip(tripId)?.schedule.find((item) => item.id === itemId);
        if (ok && before && after) toast.undo(`${formatMonthDay(after.date)}로 옮겼어요. ${after.start}에 시작해요.`, () => restoreItems([before]));
      },
      setTime: (itemId: string, patch: { start?: string; stayMinutes?: number }) => applyEdit((trip) => setItemTime(trip, itemId, patch, { stamp: stamp() }), '시간을 바꾸면서', itemId),
      setTravel(itemId: string, minutes: number | null) {
        update((trip) => setItemTravel(trip, itemId, minutes, { stamp: stamp() }));
      },
      setFixed(itemId: string, fixed: boolean) {
        update((trip) => setItemFixed(trip, itemId, fixed, { stamp: stamp() }));
      },
      /** 직접 정한 시각을 풀어요 → 다음 추천 때 시각이 바뀔 수 있어요 */
      releaseTime(itemId: string) {
        update((trip) => setItemTimeSource(trip, itemId, 'auto', { stamp: stamp() }));
        toast.show({ message: '이 일정의 시각을 추천에 맡겼어요. 다음 추천 때 바뀔 수 있어요.' });
      },

      /** 추천 결과 적용. 되돌리면 적용 전 일정 전체로 돌아가요. */
      /**
       * 추천을 적용하고, 적용 전 일정으로 정확히 되돌리는 함수를 돌려줘요.
       * 결과·되돌리기는 계획 화면의 추천 결과 배너가 보여 줘요 (PRD AC-ID3-6).
       */
      applyRecommendation(result: AutoScheduleResult): { previous: ScheduleItem[]; undo: () => void } | null {
        const trip = store.getTrip(tripId);
        if (!trip) return null;
        const previous = trip.schedule;
        update((current) => ({ ...current, schedule: result.schedule }));
        return { previous, undo: () => update((current) => ({ ...current, schedule: previous })) };
      },
    };
  }, [store, toast, tripId]);
}

export type PlanActions = ReturnType<typeof usePlanActions>;
