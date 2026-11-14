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
 * 이미지 참조를 화면에 쓸 주소로 바꿔요.
 * - `asset:/img/x.webp` → 정적 파일 주소
 * - `photo:<id>` → IndexedDB에 저장한 사진의 object URL
 * - `art:<seed>` 또는 없음 → null (CoverArt로 그려요)
 */
export function useImageUrl(ref: string | undefined, variant: 'full' | 'thumb' = 'full'): { url: string | null; loading: boolean; failed: boolean } {
  const store = useStore();
  const photoId = ref?.startsWith('photo:') ? ref.slice(6) : null;
  const key = photoId ? `${photoId}:${variant}` : null;
  const [state, setState] = useState<{ key: string | null; url: string | null; failed: boolean }>({ key: null, url: null, failed: false });

  useEffect(() => {
    if (!photoId || !key) return;
    let cancelled = false;
    const cached = urlCache.get(key);
    if (cached) {
      cached.refs += 1;
      setState({ key, url: cached.url, failed: false });
    } else {
      store.getPhotoBlob(photoId, variant).then(
        (blob) => {
          if (cancelled) return;
          if (!blob) {
            setState({ key, url: null, failed: true });
            return;
          }
          const existing = urlCache.get(key);
          const entry = existing ?? { url: URL.createObjectURL(blob), refs: 0 };
          entry.refs += 1;
          urlCache.set(key, entry);
          setState({ key, url: entry.url, failed: false });
        },
        () => {
          if (!cancelled) setState({ key, url: null, failed: true });
        },
      );
    }
    return () => {
      cancelled = true;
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
