import { type ReactNode, createContext, useContext, useEffect, useMemo, useState, useSyncExternalStore } from 'react';
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, type Preferences, type SharedItinerary, type Trip } from '@/domain/types';
import { getNow, subscribeClock } from '@/platform/clock';
import type { AppState, AppStore } from './store';

export { PROFILE_PHOTO_TRIP_ID } from '@/domain/types';

const StoreContext = createContext<AppStore | null>(null);

export function StoreProvider({ store, children }: { store: AppStore; children: ReactNode }) {
  return <StoreContext.Provider value={store}>{children}</StoreContext.Provider>;
}

export function useStore(): AppStore {
  const store = useContext(StoreContext);
  if (!store) throw new Error('StoreProvider가 필요해요');
  return store;
}

export function useAppState(): AppState {
  const store = useStore();
  return useSyncExternalStore(store.subscribe, store.getState, store.getState);
}

export function useTrips(): Trip[] {
  return useAppState().trips;
}

export function useTrip(id: string | null | undefined): Trip | undefined {
  const trips = useTrips();
  return useMemo(() => (id ? trips.find((trip) => trip.id === id) : undefined), [trips, id]);
}

export function usePhotos(tripId?: string): PhotoMeta[] {
  const photos = useAppState().photos;
  // 프로필 배경(tripId 'profile')은 여행 사진이 아니라서 전체 목록에서 빼요.
  return useMemo(() => (tripId ? photos.filter((photo) => photo.tripId === tripId) : photos.filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID)), [photos, tripId]);
}

export function usePreferences(): Preferences {
  return useAppState().preferences;
}

export function useShared(): SharedItinerary[] {
  return useAppState().shared;
}

/** 현재 시각. 1분마다, 그리고 디버그 시각 이동 때 갱신돼요. */
export function useNow(): Date {
  const [now, setNow] = useState(() => getNow());
  useEffect(() => {
    const tick = () => setNow(getNow());
    const timer = setInterval(tick, 60_000);
    const unsubscribe = subscribeClock(tick);
    document.addEventListener('visibilitychange', tick);
    return () => {
      clearInterval(timer);
      unsubscribe();
      document.removeEventListener('visibilitychange', tick);
    };
  }, []);
  return now;
}

const urlCache = new Map<string, { url: string; refs: number }>();

/**
 * 사진 파일을 못 읽었을 때 다시 읽어 보는 최대 횟수. 사진 정보가 먼저 보이고 파일은 조금 뒤에 저장되기 때문에
 * (가져오기·흐름 저장), 못 읽은 채로 굳지 않게 저장이 끝날 때(save가 'saving'이 아니게 될 때)마다 한 번씩 다시 읽어요.
 */
export const IMAGE_RETRY_MAX = 5;

/**
 * 이미지 참조를 화면에 쓸 주소로 바꿔요.
 * - `asset:/img/x.webp` → 정적 파일 주소
 * - `photo:<id>` → IndexedDB에 저장한 사진의 object URL
 * - `art:<seed>` 또는 없음 → null (CoverArt로 그려요)
 * 사진 파일이 아직 없으면 failed로 알리고, 저장이 끝나거나 사진 목록이 바뀌면 (최대 IMAGE_RETRY_MAX번) 다시 읽어요.
 */
export function useImageUrl(ref: string | undefined, variant: 'full' | 'thumb' = 'full'): { url: string | null; loading: boolean; failed: boolean } {
  const store = useStore();
  const photoId = ref?.startsWith('photo:') ? ref.slice(6) : null;
  const key = photoId ? `${photoId}:${variant}` : null;
  const [state, setState] = useState<{ key: string | null; url: string | null; failed: boolean }>({ key: null, url: null, failed: false });

  useEffect(() => {
    if (!photoId || !key) return;
    let cancelled = false;
    /** 이 화면이 캐시 항목을 하나 잡았는지 (잡은 것만 정리할 때 놓아요) */
    let acquired = false;
    let reading = false;
    let failed = false;
    let attempts = 0;
    // 읽기 시작한 뒤로 저장이 끝났거나 사진 목록이 바뀌었는지: 그럴 때만 다시 읽어요
    let dirty = false;
    let writing = store.getState().save === 'saving';
    let lastPhotos = store.getState().photos;
    let unsubscribe: (() => void) | null = null;
    const stopWatching = () => {
      unsubscribe?.();
      unsubscribe = null;
    };
    const take = (entry: { url: string; refs: number }) => {
      entry.refs += 1;
      acquired = true;
      stopWatching();
      setState({ key, url: entry.url, failed: false });
    };
    const retry = () => {
      // 쓰는 중이면 파일이 아직일 수 있어요: 쓰기가 끝날 때까지 기다려요
      if (cancelled || acquired || reading || !failed || !dirty || writing) return;
      if (attempts >= IMAGE_RETRY_MAX) {
        stopWatching();
        return;
      }
      read();
    };
    const fail = () => {
      failed = true;
      // 이미 실패로 보이고 있으면 같은 상태를 돌려줘서 다시 그리지 않아요
      setState((current) => (current.key === key && current.failed && current.url === null ? current : { key, url: null, failed: true }));
      retry();
    };
    function read() {
      const cached = urlCache.get(key as string);
      if (cached) {
        take(cached);
        return;
      }
      dirty = false;
      attempts += 1;
      reading = true;
      store.getPhotoBlob(photoId as string, variant).then(
        (blob) => {
          reading = false;
          if (cancelled) return;
          if (!blob) {
            fail();
            return;
          }
          const existing = urlCache.get(key as string);
          const entry = existing ?? { url: URL.createObjectURL(blob), refs: 0 };
          urlCache.set(key as string, entry);
          take(entry);
        },
        () => {
          reading = false;
          if (!cancelled) fail();
        },
      );
    }
    unsubscribe = store.subscribe(() => {
      const now = store.getState();
      if (now.photos !== lastPhotos) {
        lastPhotos = now.photos;
        dirty = true;
      }
      if (now.save === 'saving') writing = true;
      else if (writing) {
        writing = false;
        dirty = true;
      }
      retry();
    });
    read();
    return () => {
      cancelled = true;
      stopWatching();
      if (!acquired) return;
      const entry = urlCache.get(key);
      if (entry) {
        entry.refs -= 1;
        if (entry.refs <= 0) {
          // 바로 지우지 않고 잠깐 뒤에 지워요 (화면 전환 때 깜빡임 방지)
          setTimeout(() => {
            const latest = urlCache.get(key);
            if (latest && latest.refs <= 0) {
              URL.revokeObjectURL(latest.url);
              urlCache.delete(key);
            }
          }, 30_000);
        }
      }
    };
  }, [store, photoId, key, variant]);

  if (!ref) return { url: null, loading: false, failed: false };
  if (ref.startsWith('asset:')) return { url: ref.slice(6), loading: false, failed: false };
  if (photoId) {
    const ready = state.key === key;
    return { url: ready ? state.url : null, loading: !ready, failed: ready && state.failed };
  }
  return { url: null, loading: false, failed: false };
}
