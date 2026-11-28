/**
 * 내 여행(/trips)과 다이어리 책장(/diary)이 같이 쓰는 여행 관리 동작: 보관·보관 해제·삭제(되돌리기 토스트)와 수정·공유 주소.
 * 지난 여행은 다이어리에서, 계획·예정 여행은 내 여행에서 관리해요(2026-11-15 소유자 결정).
 */
import { useCallback, useMemo } from 'react';
import { useStore } from '@/data/hooks';
import type { Trip } from '@/domain/types';
import { useToast } from '@/ui';

/** 여행 고치기 화면 */
export const editHref = (trip: Pick<Trip, 'id'>): string => `/trips/${trip.id}/edit`;

/** 공유 일정으로 올리기(탐색 › 공유 일정의 게시 대화상자가 이 여행을 골라 열려요) */
export const shareHref = (trip: Pick<Trip, 'id'>): string => `/explore?tab=shared&share=${trip.id}`;

/** 샘플 여행과 보관한 여행은 공유하지 않아요 */
export const canShare = (trip: Pick<Trip, 'isSample' | 'archived'>): boolean => !trip.isSample && !trip.archived;

export interface TripActions {
  /** 보관 ↔ 보관 해제 (되돌리기 토스트) */
  toggleArchive: (trip: Trip) => void;
  /** 삭제 (되돌리기 토스트) */
  remove: (trip: Trip) => void;
}

export function useTripActions(): TripActions {
  const store = useStore();
  const toast = useToast();

  const toggleArchive = useCallback(
    (trip: Trip) => {
      const archiving = !trip.archived;
      store.updateTrip(trip.id, (current) => ({ ...current, archived: archiving }));
      toast.undo(archiving ? `“${trip.name}” 여행을 보관함으로 옮겼어요.` : `“${trip.name}” 여행을 보관함에서 꺼냈어요.`, () => store.updateTrip(trip.id, (current) => ({ ...current, archived: !archiving })));
    },
    [store, toast],
  );

  const remove = useCallback(
    (trip: Trip) => {
      const undo = store.removeTrip(trip.id);
      toast.undo(`“${trip.name}” 여행을 삭제했어요.`, undo);
    },
    [store, toast],
  );

  return useMemo(() => ({ toggleArchive, remove }), [toggleArchive, remove]);
}
