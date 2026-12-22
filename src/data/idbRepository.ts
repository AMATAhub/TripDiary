import { type DBSchema, type IDBPDatabase, openDB } from 'idb';
import { SCHEMA_VERSION, type PhotoMeta, type Preferences, type SharedItinerary, type Trip } from '@/domain/types';
import { applyWriteFaults } from '@/debug/faults';
import { type PhotoBlobs, type PhotoVariant, type Repository, StorageUnavailableError } from './repository';

interface TtotteonaDB extends DBSchema {
  trips: { key: string; value: Trip };
  photos: { key: string; value: PhotoMeta; indexes: { byTrip: string } };
  photoBlobs: { key: string; value: Blob };
  shared: { key: string; value: SharedItinerary };
  kv: { key: string; value: unknown };
}

export const DB_NAME = 'ttotteona';

/**
 * IndexedDB 구현. DB 버전 = SCHEMA_VERSION.
 * 구조 변경은 upgrade()에 버전별로 덧붙이고, 기존 store는 지우지 않아요 (실패해도 원본 보존).
 */
export class IdbRepository implements Repository {
  readonly kind = 'indexeddb' as const;
  private db: IDBPDatabase<TtotteonaDB> | undefined;

  constructor(private readonly name: string = DB_NAME) {}

  async init(): Promise<void> {
    if (typeof indexedDB === 'undefined') throw new StorageUnavailableError();
    try {
      this.db = await openDB<TtotteonaDB>(this.name, SCHEMA_VERSION, {
        upgrade(db) {
          if (!db.objectStoreNames.contains('trips')) db.createObjectStore('trips', { keyPath: 'id' });
          if (!db.objectStoreNames.contains('photos')) {
            const store = db.createObjectStore('photos', { keyPath: 'id' });
            store.createIndex('byTrip', 'tripId');
          }
          if (!db.objectStoreNames.contains('photoBlobs')) db.createObjectStore('photoBlobs');
          if (!db.objectStoreNames.contains('shared')) db.createObjectStore('shared', { keyPath: 'token' });
          if (!db.objectStoreNames.contains('kv')) db.createObjectStore('kv');
        },
      });
    } catch (error) {
      throw new StorageUnavailableError(error);
    }
  }

  private get conn(): IDBPDatabase<TtotteonaDB> {
    if (!this.db) throw new StorageUnavailableError();
    return this.db;
  }

  listTrips(): Promise<Trip[]> {
    return this.conn.getAll('trips');
  }
  getTrip(id: string): Promise<Trip | undefined> {
    return this.conn.get('trips', id);
  }
  async putTrip(trip: Trip): Promise<void> {
    await applyWriteFaults();
    await this.conn.put('trips', trip);
  }
  async deleteTrip(id: string): Promise<void> {
    await applyWriteFaults();
    await this.conn.delete('trips', id);
  }

  listPhotos(): Promise<PhotoMeta[]> {
    return this.conn.getAll('photos');
  }
  async putPhoto(meta: PhotoMeta, blobs?: PhotoBlobs): Promise<void> {
    await applyWriteFaults();
    const tx = this.conn.transaction(['photos', 'photoBlobs'], 'readwrite');
    await tx.objectStore('photos').put(meta);
    if (blobs) {
      await tx.objectStore('photoBlobs').put(blobs.full, `${meta.id}:full`);
      await tx.objectStore('photoBlobs').put(blobs.thumb, `${meta.id}:thumb`);
    }
    await tx.done;
  }
  getPhotoBlob(id: string, variant: PhotoVariant): Promise<Blob | undefined> {
    return this.conn.get('photoBlobs', `${id}:${variant}`);
  }
  async putPhotoBlob(id: string, variant: PhotoVariant, blob: Blob): Promise<void> {
    const tx = this.conn.transaction(['photos', 'photoBlobs'], 'readwrite');
    if ((await tx.objectStore('photos').getKey(id)) !== undefined) await tx.objectStore('photoBlobs').put(blob, `${id}:${variant}`);
    await tx.done;
  }
  async deletePhoto(id: string): Promise<void> {
    await applyWriteFaults();
    const tx = this.conn.transaction(['photos', 'photoBlobs'], 'readwrite');
    await tx.objectStore('photos').delete(id);
    await tx.objectStore('photoBlobs').delete(`${id}:full`);
    await tx.objectStore('photoBlobs').delete(`${id}:thumb`);
    await tx.done;
  }

  async getPreferences(): Promise<Preferences | undefined> {
    return (await this.conn.get('kv', 'preferences')) as Preferences | undefined;
  }
  async putPreferences(preferences: Preferences): Promise<void> {
    await applyWriteFaults();
    await this.conn.put('kv', preferences, 'preferences');
  }

  listShared(): Promise<SharedItinerary[]> {
    return this.conn.getAll('shared');
  }
  async putShared(shared: SharedItinerary): Promise<void> {
    await applyWriteFaults();
    await this.conn.put('shared', shared);
  }
  async deleteShared(token: string): Promise<void> {
    await applyWriteFaults();
    await this.conn.delete('shared', token);
  }

  async getMeta<T>(key: string): Promise<T | undefined> {
    return (await this.conn.get('kv', `meta:${key}`)) as T | undefined;
  }
  async setMeta(key: string, value: unknown): Promise<void> {
    await this.conn.put('kv', value, `meta:${key}`);
  }

  async clearAll(): Promise<void> {
    const tx = this.conn.transaction(['trips', 'photos', 'photoBlobs', 'shared', 'kv'], 'readwrite');
    await Promise.all([
      tx.objectStore('trips').clear(),
      tx.objectStore('photos').clear(),
      tx.objectStore('photoBlobs').clear(),
      tx.objectStore('shared').clear(),
      tx.objectStore('kv').clear(),
    ]);
    await tx.done;
  }
}
