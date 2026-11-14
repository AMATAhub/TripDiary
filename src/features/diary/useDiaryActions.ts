/**
 * 다이어리의 쓰기 동작 (방문 기록·사진 연결·대표 사진). 화면은 저장소 대신 이 훅을 불러요.
 * 삭제는 확인창 대신 되돌리기 토스트로.
 */
import { useCallback, useMemo } from 'react';
import { useStore } from '@/data/hooks';
import type { LocalDate } from '@/domain/date';
import { type PhotoMeta, type ScheduleItem, type Trip, type Visit, newId } from '@/domain/types';
import { getNow } from '@/platform/clock';
import { useToast } from '@/ui';

export interface VisitDraft {
  id?: string;
  date: LocalDate;
  title: string;
  time?: string;
  placeId?: string;
  memo: string;
  /** "다녀왔어요"로 남긴 계획 항목 */
  scheduleItemId?: string;
}

export function useDiaryActions(trip: Trip | undefined) {
  const store = useStore();
  const toast = useToast();
  const tripId = trip?.id;

  const saveVisit = useCallback(
    (draft: VisitDraft): Visit | null => {
      if (!tripId) return null;
      const stamp = getNow().toISOString();
      const visit: Visit = {
        id: draft.id ?? newId('vs'),
        date: draft.date,
        title: draft.title.trim(),
        time: draft.time || undefined,
        placeId: draft.placeId || undefined,
        memo: draft.memo,
        ...(draft.scheduleItemId ? { scheduleItemId: draft.scheduleItemId } : {}),
        updatedAt: stamp,
      };
      try {
        store.updateTrip(tripId, (current) => {
          const existing = current.visits.find((item) => item.id === visit.id);
          // 고칠 때 계획 항목 연결은 그대로 이어 가요 (장소를 바꾸면 끊어요)
          const keepLink = existing?.scheduleItemId && !visit.scheduleItemId && existing.placeId === visit.placeId ? { scheduleItemId: existing.scheduleItemId } : {};
          const next = { ...visit, ...keepLink };
          return { ...current, visits: existing ? current.visits.map((item) => (item.id === visit.id ? next : item)) : [...current.visits, next], updatedAt: stamp };
        });
      } catch {
        toast.error('방문 기록을 저장하지 못했어요. 이전 기록은 그대로예요.');
        return null;
      }
      return visit;
    },
    [store, toast, tripId],
  );

  const removeVisitNow = useCallback(
    (visitId: string) => {
      if (!tripId) return;
      store.updateTrip(tripId, (current) => ({ ...current, visits: current.visits.filter((item) => item.id !== visitId), updatedAt: getNow().toISOString() }));
    },
    [store, tripId],
  );

  /** 계획 항목을 한 번에 "다녀왔어요"로 (예정 시간은 바꾸지 않아요) */
  const markVisited = useCallback(
    (plan: ScheduleItem, placeName: string) => {
      const visit = saveVisit({ date: plan.date, title: placeName, time: plan.start, placeId: plan.placeId, memo: '', scheduleItemId: plan.id });
      if (!visit) return;
      toast.show({
        message: `${placeName}에 다녀왔다고 남겼어요. 시간은 기록 수정에서 바꿀 수 있어요.`,
        actionLabel: '되돌리기',
        onAction: () => removeVisitNow(visit.id),
      });
    },
    [saveVisit, toast, removeVisitNow],
  );

  const deleteVisit = useCallback(
    (visit: Visit, photos: readonly PhotoMeta[]) => {
      if (!tripId) return;
      const linked = photos.filter((photo) => photo.visitId === visit.id);
      removeVisitNow(visit.id);
      linked.forEach((photo) => store.updatePhoto(photo.id, { visitId: undefined }));
      toast.undo('방문 기록을 지웠어요. 연결된 사진은 사진 앨범에 남아 있어요.', () => {
        store.updateTrip(tripId, (current) => (current.visits.some((item) => item.id === visit.id) ? current : { ...current, visits: [...current.visits, visit] }));
        linked.forEach((photo) => store.updatePhoto(photo.id, { visitId: visit.id, placeId: photo.placeId }));
      });
    },
    [store, toast, tripId, removeVisitNow],
  );

  const relinkPhoto = useCallback(
    (photo: PhotoMeta, link: { date: LocalDate; placeId?: string; visitId?: string } | null) => {
      if (!link) {
        store.updatePhoto(photo.id, { placeId: undefined, visitId: undefined, linkSource: 'none', evidence: undefined });
        toast.show({
          message: '연결만 풀었어요. 사진은 이 날짜에 그대로 있어요.',
          actionLabel: '되돌리기',
          onAction: () => store.updatePhoto(photo.id, { placeId: photo.placeId, visitId: photo.visitId, linkSource: photo.linkSource, evidence: photo.evidence }),
        });
        return;
      }
      // 직접 고른 연결이면 자동 연결 근거는 더 이상 맞지 않아요
      store.updatePhoto(photo.id, { date: link.date, placeId: link.placeId, visitId: link.visitId, linkSource: link.placeId || link.visitId ? 'user' : 'none', evidence: undefined });
    },
    [store, toast],
  );

  const deletePhotos = useCallback(
    (ids: string[]) => {
      if (ids.length === 0) return;
      const coverBefore = trip?.cover;
      const coverRemoved = !!coverBefore && ids.some((id) => coverBefore === `photo:${id}`);
      const undo = store.removePhotos(ids);
      if (coverRemoved && tripId) store.updateTrip(tripId, (current) => ({ ...current, cover: undefined }));
      toast.undo(ids.length === 1 ? '앱에 저장한 사진을 지웠어요. 기기 원본은 그대로예요.' : `사진 ${ids.length}장을 지웠어요. 기기 원본은 그대로예요.`, () => {
        undo();
        if (coverRemoved && tripId) store.updateTrip(tripId, (current) => ({ ...current, cover: coverBefore }));
      });
    },
    [store, toast, trip?.cover, tripId],
  );

  const setCover = useCallback(
    (photoId: string) => {
      if (!tripId) return;
      const before = trip?.cover;
      store.updateTrip(tripId, (current) => ({ ...current, cover: `photo:${photoId}` }));
      toast.show({
        message: '이 여행의 대표 사진으로 정했어요.',
        actionLabel: '되돌리기',
        onAction: () => store.updateTrip(tripId, (current) => ({ ...current, cover: before })),
      });
    },
    [store, toast, trip?.cover, tripId],
  );

  return useMemo(
    () => ({ saveVisit, markVisited, deleteVisit, relinkPhoto, deletePhotos, setCover }),
    [saveVisit, markVisited, deleteVisit, relinkPhoto, deletePhotos, setCover],
  );
}
