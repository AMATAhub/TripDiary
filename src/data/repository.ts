/**
 * 저장소 인터페이스. UI와 store는 이 인터페이스만 알아요.
 * 구현: IndexedDB(기본) · 메모리(테스트·IndexedDB 사용 불가 시) · Supabase(동기화, src/data/supabase).
 */
import type { PhotoMeta, Preferences, SharedItinerary, Trip } from '@/domain/types';

export type PhotoVariant = 'full' | 'thumb';

export interface PhotoBlobs {
  full: Blob;
  thumb: Blob;
}

export interface Repository {
  readonly kind: 'indexeddb' | 'memory';
  init(): Promise<void>;

  listTrips(): Promise<Trip[]>;
  getTrip(id: string): Promise<Trip | undefined>;
  putTrip(trip: Trip): Promise<void>;
  deleteTrip(id: string): Promise<void>;

  listPhotos(): Promise<PhotoMeta[]>;
  putPhoto(meta: PhotoMeta, blobs?: PhotoBlobs): Promise<void>;
  getPhotoBlob(id: string, variant: PhotoVariant): Promise<Blob | undefined>;
  /** 계정에서 받은 사진 파일 하나를 채워요. 그사이 사진을 지웠으면 아무것도 쓰지 않아요 */
  putPhotoBlob(id: string, variant: PhotoVariant, blob: Blob): Promise<void>;
  deletePhoto(id: string): Promise<void>;

  getPreferences(): Promise<Preferences | undefined>;
  putPreferences(preferences: Preferences): Promise<void>;

  /** 내가 내놓은 공유 일정과 저장해 둔 남의 공유 일정 */
  listShared(): Promise<SharedItinerary[]>;
  putShared(shared: SharedItinerary): Promise<void>;
  deleteShared(token: string): Promise<void>;

  getMeta<T>(key: string): Promise<T | undefined>;
  setMeta(key: string, value: unknown): Promise<void>;

  /** 여행·사진·설정·공유 전부 지워요 (빈 여행장으로 초기화) */
  clearAll(): Promise<void>;
}

export class StorageUnavailableError extends Error {
  constructor(cause?: unknown) {
    super('이 브라우저에서는 기기 저장소를 쓸 수 없어요');
    this.name = 'StorageUnavailableError';
    this.cause = cause;
  }
}

export function isQuotaError(error: unknown): boolean {
  return error instanceof Error && (error.name === 'QuotaExceededError' || /quota/i.test(error.message));
}
