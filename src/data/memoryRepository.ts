import type { PhotoMeta, Preferences, SharedItinerary, Trip } from '@/domain/types';
import { applyWriteFaults } from '@/debug/faults';
import type { PhotoBlobs, PhotoVariant, Repository } from './repository';

/** 테스트용, 그리고 IndexedDB를 쓸 수 없을 때의 임시 저장소 (새로고침하면 사라져요) */
export class MemoryRepository implements Repository {
  readonly kind = 'memory' as const;
  private trips = new Map<string, Trip>();
  private photos = new Map<string, PhotoMeta>();
  private blobs = new Map<string, Partial<PhotoBlobs>>();
  private shared = new Map<string, SharedItinerary>();
  private meta = new Map<string, unknown>();
  private preferences: Preferences | undefined;

  async init(): Promise<void> {}

  async listTrips(): Promise<Trip[]> {
    return structuredClone([...this.trips.values()]);
  }
  async getTrip(id: string): Promise<Trip | undefined> {
    const trip = this.trips.get(id);
    return trip ? structuredClone(trip) : undefined;
  }
  async putTrip(trip: Trip): Promise<void> {
    await applyWriteFaults();
    this.trips.set(trip.id, structuredClone(trip));
  }
  async deleteTrip(id: string): Promise<void> {
    await applyWriteFaults();
    this.trips.delete(id);
  }

  async listPhotos(): Promise<PhotoMeta[]> {
    return structuredClone([...this.photos.values()]);
  }
  async putPhoto(meta: PhotoMeta, blobs?: PhotoBlobs): Promise<void> {
    await applyWriteFaults();
    this.photos.set(meta.id, structuredClone(meta));
    if (blobs) this.blobs.set(meta.id, blobs);
  }
  async getPhotoBlob(id: string, variant: PhotoVariant): Promise<Blob | undefined> {
    return this.blobs.get(id)?.[variant];
  }
  async putPhotoBlob(id: string, variant: PhotoVariant, blob: Blob): Promise<void> {
    if (this.photos.has(id)) this.blobs.set(id, { ...this.blobs.get(id), [variant]: blob });
  }
  async deletePhoto(id: string): Promise<void> {
    await applyWriteFaults();
    this.photos.delete(id);
    this.blobs.delete(id);
  }

  async getPreferences(): Promise<Preferences | undefined> {
    return this.preferences ? structuredClone(this.preferences) : undefined;
  }
  async putPreferences(preferences: Preferences): Promise<void> {
    await applyWriteFaults();
    this.preferences = structuredClone(preferences);
  }

  async listShared(): Promise<SharedItinerary[]> {
    return structuredClone([...this.shared.values()]);
  }
  async putShared(shared: SharedItinerary): Promise<void> {
    await applyWriteFaults();
    this.shared.set(shared.token, structuredClone(shared));
  }
  async deleteShared(token: string): Promise<void> {
    await applyWriteFaults();
    this.shared.delete(token);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return this.meta.get(key) as T | undefined;
  }
  async setMeta(key: string, value: unknown): Promise<void> {
    this.meta.set(key, value);
  }

  async clearAll(): Promise<void> {
    this.trips.clear();
    this.photos.clear();
    this.blobs.clear();
    this.shared.clear();
    this.meta.clear();
    this.preferences = undefined;
  }
}
