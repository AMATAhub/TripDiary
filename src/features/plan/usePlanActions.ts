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
  insertPlaceAt,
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
import { type BlockKind, type FlightInput, type StayDates, QUICK_BLOCKS, blockItems, blockPlace, flightEntries, renameScheduleItem, setItemLocation, stayEntries } from '@/domain/dayPlan';
import { newId, type Place, type PlaceLocal, type ScheduleItem, type Trip } from '@/domain/types';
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
        toast.show({ message: `${josa(place.name, '을/를')} 내 장소에 담았어요.`, key: 'place-added', durationMs: 2500 });
        return place;
      },
      updatePlace(placeId: string, patch: Partial<Place>) {
        update((trip) => ({ ...trip, places: trip.places.map((place) => (place.id === placeId ? { ...place, ...patch, updatedAt: stamp() } : place)) }));
      },
      /** 일정 이름 바꾸기 (장소 이름, 빠른 채우기는 이 일정만 새 이름으로) */
      renameItem(itemId: string, name: string) {
        const at = stamp();
        update((trip) => renameScheduleItem(trip, itemId, name, at));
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
      /** onlyLast: 이어서 넣는 창에서는 알림이 쌓이지 않게 마지막 것 하나만 둬요 */
      addToSchedule(placeId: string, date: LocalDate, { onlyLast = false }: { onlyLast?: boolean } = {}): ScheduleItem | undefined {
        const trip = store.getTrip(tripId);
        if (!trip) return undefined;
        const result = addPlaceToSchedule(trip, placeId, date, { stamp: stamp() });
        if (result.error || !result.item) {
          toast.show({ message: result.error?.message ?? '일정에 넣지 못했어요.' });
          return undefined;
        }
        const item = result.item;
        update(() => result.trip);
        const name = trip.places.find((place) => place.id === placeId)?.name ?? '장소';
        toast.show({
          message: `${josa(name, '을/를')} ${formatMonthDay(item.date)} ${item.start}에 넣었어요.${result.fits === false ? ' 빈 시간이 없어 겹치는지 확인해 주세요.' : ''}`,
          actionLabel: '되돌리기',
          onAction: () => restoreItems([], [item.id]),
          ...(onlyLast ? { key: 'schedule-add' } : null),
        });
        return item;
      },
      /**
       * 장소를 그날 index번째 자리(0 = 맨 앞, 일정 수 = 맨 뒤)에 끼워 넣어요.
       * 뒤 일정이 밀리면 함께 알리고, 되돌리기 한 번으로 넣기 전으로 돌아가요.
       */
      insertAt(placeId: string, date: LocalDate, index: number): ScheduleItem | undefined {
        const trip = store.getTrip(tripId);
        if (!trip) return undefined;
        const result = insertPlaceAt(trip, placeId, date, index, { stamp: stamp() });
        if (result.error || !result.item) {
          toast.show({ message: result.error?.message ?? '일정에 넣지 못했어요.' });
          return undefined;
        }
        const item = result.item;
        const pushed = result.changed;
        update(() => result.trip);
        const name = trip.places.find((place) => place.id === placeId)?.name ?? '장소';
        const tail = `${pushed.length > 0 ? ` 뒤 일정 ${pushed.length}개를 밀었어요.` : ''}${result.fits === false ? ' 겹치는 시간이 있는지 확인해 주세요.' : ''}`;
        toast.show({ message: `${josa(name, '을/를')} ${formatMonthDay(item.date)} ${item.start}에 넣었어요.${tail}`, actionLabel: '되돌리기', onAction: () => restoreItems(pushed, [item.id]), key: 'schedule-add' });
        return item;
      },
      /**
       * 왕복 항공편(가는 편·오는 편)을 한 번에 고정 일정으로 맞춰요. replaceId가 있으면 그 항공편을 바꾸고, input이 null이면 지워요.
       * 되돌리기 한 번으로 둘 다 처음 상태로 돌아가요.
       */
      saveFlights(legs: { label: string; input: FlightInput | null; replaceId?: string }[]) {
        const trip = store.getTrip(tripId);
        if (!trip || legs.length === 0) return;
        const created = legs.flatMap((leg) => (leg.input ? [flightEntries(leg.input, stamp())] : []));
        const removeIds = new Set(legs.flatMap((leg) => (leg.replaceId ? [leg.replaceId] : [])));
        const removedPlaces = trip.places.filter((place) => removeIds.has(place.id));
        const removedItems = trip.schedule.filter((item) => removeIds.has(item.placeId));
        const addedPlaces = created.map((entry) => entry.place);
        const addedIds = new Set(addedPlaces.map((place) => place.id));
        // 여행 뒤에 도착하는 귀국편(자정 넘김)은 여행 기간 안의 부분만 일정에 넣어요
        const addedItems = created.flatMap((entry) => entry.items).filter((item) => item.date >= trip.startDate && item.date <= trip.endDate);
        update((current) => ({
          ...current,
          places: [...current.places.filter((place) => !removeIds.has(place.id)), ...addedPlaces],
          schedule: [...current.schedule.filter((item) => !removeIds.has(item.placeId)), ...addedItems],
        }));
        const saved = legs.filter((leg) => leg.input).map((leg) => leg.label);
        const cleared = legs.filter((leg) => !leg.input).map((leg) => leg.label);
        const message = [saved.length ? `${saved.join('·')} 항공편을 일정에 넣었어요.` : '', cleared.length ? `${cleared.join('·')} 항공편을 뺐어요.` : ''].filter(Boolean).join(' ');
        toast.undo(message, () =>
          update((current) => ({
            ...current,
            places: [...current.places.filter((place) => !addedIds.has(place.id)), ...removedPlaces],
            schedule: [...current.schedule.filter((item) => !addedIds.has(item.placeId)), ...removedItems],
          })),
        );
      },
      /** 숙소 체크인·체크아웃을 고른 날짜·시각에 고정 일정으로. 이 숙소의 예전 체크인·체크아웃 고정 일정은 바꿔요(다른 숙소는 그대로). */
      addStay(placeId: string, stay: StayDates) {
        const trip = store.getTrip(tripId);
        if (!trip) return;
        const items = stayEntries(placeId, stay, stamp());
        update((current) => ({ ...current, schedule: [...current.schedule.filter((item) => !(item.placeId === placeId && item.fixed)), ...items] }));
        toast.show({ message: `체크인 ${formatMonthDay(stay.inDate)} ${stay.checkIn}${items.length > 1 ? `, 체크아웃 ${formatMonthDay(stay.outDate)} ${stay.checkOut}` : ''}을 일정에 넣었어요.` });
      },
      /** 빠른 채우기(식사·이동·휴식·취침·자유 시간)를 그 시각에 넣어요. 취침처럼 자정을 넘기면 이튿날 0시부터 이어요. */
      addBlock(kind: BlockKind, date: LocalDate, start: string, end: string, title?: string) {
        const trip = store.getTrip(tripId);
        if (!trip) return;
        const at = stamp();
        const place = blockPlace(trip.places, kind, at, title);
        const items = blockItems(place.id, date, start, end, at).filter((item) => item.date >= trip.startDate && item.date <= trip.endDate);
        if (items.length === 0) return;
        update((current) => ({ ...current, places: current.places.some((entry) => entry.id === place.id) ? current.places : [...current.places, place], schedule: [...current.schedule, ...items] }));
        const label = title?.trim() || (QUICK_BLOCKS.find((block) => block.kind === kind)?.label ?? '일정');
        toast.undo(`${label} ${formatMonthDay(date)} ${start}–${end}을 넣었어요.`, () => restoreItems([], items.map((item) => item.id)));
      },
      /** 담은 장소를 고른 시간(1시간 칸으로 고른 범위 그대로)에 넣어요(일정 만들기: 시간 먼저 고르고 장소 찾기). 시각은 직접 정한 것으로 봐서 추천 일정이 옮기지 않아요. */
      placeInSlot(placeId: string, date: LocalDate, start: string, slotEnd: string) {
        const trip = store.getTrip(tripId);
        const place = trip?.places.find((entry) => entry.id === placeId);
        if (!trip || !place) return;
        // 사용자가 고른 시작·완료 시각을 그대로 써요. 완료가 시작보다 이르면 다음 날까지 이어져요(자정에서 나눠 넣어요). 24:00은 23:59로.
        const end = slotEnd >= '24:00' ? '23:59' : slotEnd;
        const items = blockItems(placeId, date, start, end, stamp()).filter((item) => item.date >= trip.startDate && item.date <= trip.endDate);
        if (items.length === 0) return;
        update((current) => ({ ...current, schedule: [...current.schedule, ...items] }));
        toast.undo(`${josa(place.name, '을/를')} ${formatMonthDay(date)} ${start}–${end <= start ? '다음 날 ' : ''}${end}에 넣었어요.`, () => restoreItems([], items.map((item) => item.id)));
      },
      /**
       * 이미 넣은 일정의 할 일을 바꿔요(시각·고정·날짜는 그대로). 담은 장소로 바꾸거나(placeId),
       * 공용 일정·새 일정 이름(block·title)으로 바꿔요. 되돌리기 토스트를 띄워요.
       */
      /** 일정의 이름·시각은 두고 위치만 지도에서 고른 곳으로 정해요. 되돌리기로 이전 장소·담은 장소를 돌려놓아요. */
      setItemLocation(itemId: string, sourceId: string, dropSource: boolean): boolean {
        const before = store.getTrip(tripId);
        const item = before?.schedule.find((entry) => entry.id === itemId);
        const source = before?.places.find((entry) => entry.id === sourceId);
        if (!before || !item || !source) return false;
        const next = setItemLocation(before, itemId, sourceId, stamp(), dropSource);
        if (next === before) return false;
        const saved = update(() => next);
        if (!saved) return false;
        const oldPlaces = new Map(before.places.map((entry) => [entry.id, entry]));
        const oldItems = before.schedule.filter((entry) => next.schedule.some((after) => after.id === entry.id && after.placeId !== entry.placeId));
        const created = next.places.filter((entry) => !oldPlaces.has(entry.id)).map((entry) => entry.id);
        const changed = before.places.filter((entry) => next.places.some((after) => after.id === entry.id && after !== entry));
        const dropped = before.places.filter((entry) => !next.places.some((after) => after.id === entry.id));
        const name = before.places.find((entry) => entry.id === item.placeId)?.name ?? '일정';
        toast.undo(`‘${name}’ 위치를 ${josa(source.name, '으로/로')} 정했어요.`, () => {
          const restore = new Map(changed.map((entry) => [entry.id, entry]));
          const items = new Map(oldItems.map((entry) => [entry.id, entry]));
          update((trip) => {
            const schedule = trip.schedule.map((entry) => items.get(entry.id) ?? entry);
            const kept = trip.places.filter((entry) => !created.includes(entry.id) || schedule.some((row) => row.placeId === entry.id)).map((entry) => restore.get(entry.id) ?? entry);
            const back = dropped.filter((entry) => !kept.some((row) => row.id === entry.id));
            return { ...trip, places: [...kept, ...back], schedule };
          });
        });
        return true;
      },
      swapItemPlace(itemId: string, next: { placeId: string } | { block: BlockKind; title?: string }, label: string) {
        const trip = store.getTrip(tripId);
        const before = trip?.schedule.find((item) => item.id === itemId);
        if (!trip || !before) return;
        const at = stamp();
        const place = 'placeId' in next ? trip.places.find((entry) => entry.id === next.placeId) : blockPlace(trip.places, next.block, at, next.title);
        if (!place || place.id === before.placeId) return;
        update((current) => ({
          ...current,
          places: current.places.some((entry) => entry.id === place.id) ? current.places : [...current.places, place],
          schedule: current.schedule.map((item) => (item.id === itemId ? { ...item, placeId: place.id, updatedAt: at } : item)),
        }));
        toast.undo(`${josa(label, '으로/로')} 바꿨어요.`, () => restoreItems([before]));
      },
      /** 추천을 그 시각에 넣어요(장소가 없으면 담고). 시각은 직접 정한 것으로 봐서 추천 일정이 옮기지 않아요. */
      addAt(candidate: PlaceCandidate, date: LocalDate, start: string, end: string) {
        const trip = store.getTrip(tripId);
        if (!trip) return;
        const place = isSaved(candidate, trip.places) ?? candidateToPlace(candidate, stamp());
        const item: ScheduleItem = { id: newId('sc'), placeId: place.id, date, start, end, fixed: false, travelMinutes: 0, travelSource: 'estimated', timeSource: 'user', updatedAt: stamp() };
        update((current) => ({ ...current, places: current.places.some((entry) => entry.id === place.id) ? current.places : [...current.places, place], schedule: [...current.schedule, item] }));
        toast.undo(`${josa(place.name, '을/를')} ${formatMonthDay(date)} ${start}에 넣었어요.`, () => restoreItems([], [item.id]));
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
      /** 머무는 시간 줄이기: 줄여서 뒤 일정이 밀릴 일은 없어요. 이미 겹쳐 있던 일정도 건드리지 않아요 */
      shortenStay: (itemId: string, stayMinutes: number) => applyEdit((trip) => setItemTime(trip, itemId, { stayMinutes }, { stamp: stamp(), pushFollowing: false }), '시간을 바꾸면서', itemId),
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
