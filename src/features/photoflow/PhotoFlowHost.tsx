import { Suspense, lazy, useCallback } from 'react';
import { useLocation, useNavigate, useSearchParams } from 'react-router';
import { usePhotos } from '@/data/hooks';
import { dateInTimeZone, deviceTimeZone, isValidDate } from '@/domain/date';
import type { Trip } from '@/domain/types';
import { useToast } from '@/ui';
import type { SaveResult } from './saveFlow';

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

  const close = useCallback(() => {
    if (fromDiary) navigate(-1);
    else {
      const next = new URLSearchParams(params);
      next.delete('flow');
      next.delete('scope');
      navigate(`/diary${next.size > 0 ? `?${next.toString()}` : ''}`, { replace: true });
    }
    focusMainSoon();
  }, [fromDiary, navigate, params]);

  const onSaved = useCallback(
    (result: SaveResult) => {
      const first = result.dates[0];
      navigate(`/diary?trip=${result.tripId}${first ? `&date=${first}` : ''}`, { replace: true });
      focusMainSoon();
      const saved = result.photoIds.length;
      if (result.createdTrip) {
        // 되돌리면 만든 여행도 지워지니 책장으로 돌아가요
        toast.undo(`여행을 만들고 사진 ${saved}장으로 흐름을 채웠어요.`, () => {
          result.undo();
          navigate('/diary', { replace: true });
        });
      } else if (saved > 0) {
        toast.undo(`사진 ${saved}장으로 흐름을 채웠어요.${result.visitIds.length > 0 ? ` 방문 기록 ${result.visitIds.length}개를 남겼어요.` : ''} 예정 시간은 바꾸지 않았어요.`, result.undo);
      }
      if (result.failed > 0) toast.error(`${result.failed}장은 저장하지 못했어요. 나머지 사진은 저장했어요.`);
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
