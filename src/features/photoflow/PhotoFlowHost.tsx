import { Suspense, lazy, useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { usePhotos } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, isValidDate } from '@/domain/date';
import type { Trip } from '@/domain/types';
import { useToast } from '@/ui';
import { stepsBack } from '@/ui/backClose';
import { type SaveResult, saveMessages } from './saveFlow';

const PhotoFlowScreen = lazy(() => import('./PhotoFlowScreen'));

/** 전체 화면을 닫으면 다시 그려진 다이어리 본문으로 포커스를 옮겨요 (셸은 경로가 바뀔 때만 옮겨요) */
function focusMainSoon(): void {
  requestAnimationFrame(() => document.getElementById('main')?.focus({ preventScroll: true }));
}

/**
 * 사진 흐름 화면 주소 (다이어리 위에 겹쳐 열려요 — 새 경로를 만들지 않고 /diary의 쿼리로):
 * - 여행 안: /diary?trip=<id>&flow=photos
 * - 오늘만: /diary?trip=<id>&flow=photos&scope=<YYYY-MM-DD>
 * - 여행 없이(사진으로 여행 만들기): /diary?flow=photos
 */
export function photoFlowHref(tripId?: string, scope?: string): string {
  const params = new URLSearchParams();
  if (tripId) params.set('trip', tripId);
  params.set('flow', 'photos');
  if (scope) params.set('scope', scope);
  return `/diary?${params.toString()}`;
}

/** 흐름 화면을 열어요. 연 곳(history)으로 돌아갈 수 있게 표시를 남겨요. */
export function useOpenPhotoFlow(): (tripId?: string, scope?: string, autoPick?: boolean) => void {
  const navigate = useNavigate();
  // autoPick: 누른 그 순간에 바로 사진 고르기 창을 열어요 (허용해 둔 기기에서만, 아니면 고르기 화면만)
  return useCallback((tripId?: string, scope?: string, autoPick?: boolean) => navigate(photoFlowHref(tripId, scope), { state: { photoFlowBack: true, ...(autoPick ? { autoPick: true } : {}) } }), [navigate]);
}

/** 주소에 flow=photos가 있으면 전체 화면 흐름을 열어요 (다이어리 화면이 그려요) */
export function PhotoFlowHost({ trips, now }: { trips: readonly Trip[]; now: Date }) {
  const [params] = useSearchParams();
  const location = useLocation();
  const navigate = useNavigate();
  const toast = useToast();
  const allPhotos = usePhotos();
  const open = params.get('flow') === 'photos';
  const tripId = params.get('trip');
  const trip = tripId ? (trips.find((item) => item.id === tripId) ?? null) : null;
  const rawScope = params.get('scope');
  const scope = trip && rawScope && isValidDate(rawScope) && rawScope >= trip.startDate && rawScope <= trip.endDate ? rawScope : undefined;
  const fromDiary = (location.state as { photoFlowBack?: boolean } | null)?.photoFlowBack === true;
  const autoPick = (location.state as { autoPick?: boolean } | null)?.autoPick === true;

  const close = useCallback((discarded?: boolean) => {
    // 정리한 흐름을 버리고 닫았으면 아무것도 저장하지 않았다고 알려요 (여행·사진이 일부만 남지 않아요)
    if (discarded) toast.show({ message: tripId ? '저장하지 않았어요. 이 여행의 기록은 그대로예요.' : '저장하지 않았어요. 여행과 사진은 만들지 않았어요.', key: 'photo-flow-discarded' });
    if (fromDiary) navigate(stepsBack());
    else {
      const next = new URLSearchParams(params);
      next.delete('flow');
      next.delete('scope');
      navigate(`/diary${next.size > 0 ? `?${next.toString()}` : ''}`, { replace: true });
    }
    focusMainSoon();
  }, [fromDiary, navigate, params, toast, tripId]);

  const onSaved = useCallback(
    (result: SaveResult, stillOpen: boolean) => {
      // 저장 중에 브라우저 뒤로 가기 등으로 흐름 화면을 떠났으면 사용자가 간 곳을 그대로 두고 알림만 보여요
      if (stillOpen) {
        const first = result.dates[0];
        navigate(`/diary?trip=${result.tripId}${first ? `&date=${first}` : ''}`, { replace: true });
        focusMainSoon();
      }
      const messages = saveMessages(result);
      if (messages.undo) {
        if (result.createdTrip) {
          // 되돌리면 만든 여행도 지워지니 책장으로 돌아가요 (흐름에서 바로 온 경우만)
          toast.undo(messages.undo, () => {
            result.undo();
            if (stillOpen) navigate('/diary', { replace: true });
          });
        } else toast.undo(messages.undo, result.undo);
      }
      if (messages.error) toast.error(messages.error);
    },
    [navigate, toast],
  );

  // 여행 주소가 틀렸으면(지운 여행) 흐름을 열지 않아요 — 다이어리가 안내해요
  if (!open || (tripId && !trip)) return null;
  return (
    <Suspense fallback={null}>
      <PhotoFlowScreen autoPick={autoPick} key={`${trip?.id ?? 'new'}:${scope ?? ''}`} trip={trip} trips={trips} allPhotos={allPhotos} scopeDate={scope} today={dateInTimeZone(now, deviceTimeZone())} onClose={close} onSaved={onSaved} />
    </Suspense>
  );
}
