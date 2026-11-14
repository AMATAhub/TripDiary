/**
 * 앱 상태 저장소. 화면은 이 store(와 hooks.ts)만 쓰고 Repository를 직접 부르지 않아요.
 *
 * - 낙관적 업데이트: 화면 상태를 먼저 바꾸고 뒤에서 저장해요. 저장이 실패하면 그 항목만 되돌리고 알려요.
 * - 탭 동기화: 저장이 끝나면 BroadcastChannel로 알리고, 다른 탭은 그 항목만 다시 읽어요.
 * - 어떤 실패에서도 저장소의 기존 기록을 덮어쓰지 않아요.
 */
import {
  type PhotoMeta,
  type Preferences,
  type SharedItinerary,
  type Trip,
  defaultPreferences,
  photoMetaSchema,
  preferencesSchema,
  sharedItinerarySchema,
  tripSchema,
} from '@/domain/types';
import { mergeTrips, sameTripContent } from '@/domain/merge';
import { recordDeletions } from '@/domain/tombstones';
import { getNow } from '@/platform/clock';
import { type PhotoBlobs, type PhotoVariant, type Repository, isQuotaError } from './repository';

export type SaveStatus = 'idle' | 'saving' | 'error';

export interface StoreNotice {
  kind: 'save-failed' | 'quota' | 'storage-unavailable' | 'synced-from-tab' | 'conflict' | 'dropped-invalid';
  message: string;
}

export interface AppState {
  status: 'loading' | 'ready' | 'error';
  trips: Trip[];
  photos: PhotoMeta[];
  shared: SharedItinerary[];
  preferences: Preferences;
  storage: { kind: Repository['kind']; persisted: boolean | null };
  save: SaveStatus;
  /** 저장 실패로 아직 기기에 못 쓴 변경 수 */
  failedWrites: number;
}

type Listener = () => void;
type NoticeListener = (notice: StoreNotice) => void;

type SyncMessage =
  | { type: 'trip'; id: string }
  | { type: 'trip-deleted'; id: string }
  | { type: 'photos' }
  | { type: 'preferences' }
  | { type: 'shared' }
  | { type: 'reset' };

const CHANNEL = 'ttotteona:sync:v2';

/** 첫 실행 처리(샘플 넣기·원본 기록 옮기기)를 마쳤는지 표시하는 meta 키 */
export const FIRST_RUN_KEY = 'first-run-done';
/** 원본 앱 기록 옮기기를 마쳤는지 표시하는 meta 키 (migrations/legacyLocalStorage와 같은 값) */
export const LEGACY_MIGRATED_KEY = 'legacy-migrated';

export class AppStore {
  private state: AppState;
  private listeners = new Set<Listener>();
  private noticeListeners = new Set<NoticeListener>();
  /** 화면이 뜨기 전에 생긴 안내(원본 기록 옮기기 결과 등). 화면이 뜨면 한 번 보여 줘요. */
  readonly startupNotices: StoreNotice[] = [];
  private queues = new Map<string, Promise<void>>();
  private pending = new Map<string, number>();
  private channel: BroadcastChannel | undefined;
  /** 저장소에 실제로 들어 있는 것으로 확인된 마지막 여행 (저장 실패 때 여기로 되돌려요) */
  private savedTrips = new Map<string, Trip>();

  constructor(private repo: Repository) {
    this.state = {
      status: 'loading',
      trips: [],
      photos: [],
      shared: [],
      preferences: defaultPreferences(),
      storage: { kind: repo.kind, persisted: null },
      save: 'idle',
      failedWrites: 0,
    };
  }

  // ───────────── 구독 ─────────────

  getState = (): AppState => this.state;

  subscribe = (listener: Listener): (() => void) => {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  };

  onNotice(listener: NoticeListener): () => void {
    this.noticeListeners.add(listener);
    return () => this.noticeListeners.delete(listener);
  }

  get repository(): Repository {
    return this.repo;
  }

  private set(patch: Partial<AppState>): void {
    this.state = { ...this.state, ...patch };
    this.listeners.forEach((listener) => listener());
  }

  private notice(notice: StoreNotice): void {
    this.noticeListeners.forEach((listener) => listener(notice));
  }

  // ───────────── 시작 ─────────────

  async init(): Promise<void> {
    try {
      await this.repo.init();
      await this.reloadAll();
      this.openChannel();
      void this.requestPersistence();
    } catch (error) {
      console.warn('[store] init failed', error);
      this.set({ status: 'error' });
      this.notice({ kind: 'storage-unavailable', message: '기기 저장소를 열지 못했어요. 지금 만든 기록은 이 탭을 닫으면 사라질 수 있어요.' });
    }
  }

  /** 저장소 구현을 바꿔 끼워요 (IndexedDB 사용 불가 → 메모리). */
  async swapRepository(repo: Repository): Promise<void> {
    this.repo = repo;
    this.set({ storage: { kind: repo.kind, persisted: false } });
    await this.repo.init();
    await this.reloadAll();
  }

  async reloadAll(): Promise<void> {
    const [rawTrips, rawPhotos, rawShared, rawPrefs] = await Promise.all([
      this.repo.listTrips(),
      this.repo.listPhotos(),
      this.repo.listShared(),
      this.repo.getPreferences(),
    ]);
    let dropped = 0;
    const keep = <T>(items: unknown[], parse: (item: unknown) => { success: true; data: T } | { success: false }): T[] => {
      const out: T[] = [];
      for (const item of items) {
        const result = parse(item);
        if (result.success) out.push(result.data);
        else dropped += 1;
      }
      return out;
    };
    const trips = keep<Trip>(rawTrips, (item) => tripSchema.safeParse(item));
    const photos = keep<PhotoMeta>(rawPhotos, (item) => photoMetaSchema.safeParse(item));
    const shared = keep<SharedItinerary>(rawShared, (item) => sharedItinerarySchema.safeParse(item));
    const prefs = preferencesSchema.safeParse(rawPrefs ?? {});
    this.savedTrips = new Map(trips.map((trip) => [trip.id, trip]));
    this.set({
      status: 'ready',
      trips,
      photos,
      shared,
      preferences: prefs.success ? prefs.data : defaultPreferences(),
    });
    if (dropped > 0) {
      // 읽지 못한 기록은 저장소에 그대로 남겨 둬요 (지우지 않아요).
      this.notice({ kind: 'dropped-invalid', message: `읽지 못한 기록이 ${dropped}개 있어요. 저장소에는 그대로 남아 있어요.` });
    }
  }

  private async requestPersistence(): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.persist) {
        this.set({ storage: { ...this.state.storage, persisted: null } });
        return;
      }
      const already = await navigator.storage.persisted();
      const persisted = already || (await navigator.storage.persist());
      this.set({ storage: { ...this.state.storage, persisted } });
    } catch {
      this.set({ storage: { ...this.state.storage, persisted: null } });
    }
  }

  // ───────────── 탭 동기화 ─────────────

  private openChannel(): void {
    if (typeof BroadcastChannel === 'undefined' || this.channel) return;
    this.channel = new BroadcastChannel(CHANNEL);
    this.channel.onmessage = (event: MessageEvent<SyncMessage>) => {
      void this.handleSync(event.data);
    };
  }

  private broadcast(message: SyncMessage): void {
    try {
      this.channel?.postMessage(message);
    } catch {
      /* 채널을 못 써도 저장은 이미 끝났어요 */
    }
  }

  private async handleSync(message: SyncMessage): Promise<void> {
    try {
      switch (message.type) {
        case 'trip': {
          const raw = await this.repo.getTrip(message.id);
          const parsed = tripSchema.safeParse(raw);
          if (!parsed.success) return;
          const remote = parsed.data;
          this.savedTrips.set(remote.id, remote);
          const local = this.state.trips.find((trip) => trip.id === remote.id);
          if (!local) {
            this.set({ trips: [...this.state.trips, remote] });
            return;
          }
          // 항상 항목 단위로 합쳐요. 다른 탭이 이 탭의 마지막 저장을 못 보고 덮어썼어도(저장 경합)
          // 이 탭의 변경과 삭제 표식이 사라지지 않아요. 합친 결과가 저장소와 같으면 다시 저장하지 않아요.
          const merged = mergeTrips(local, remote);
          if (sameTripContent(merged.trip, remote)) {
            this.set({ trips: this.state.trips.map((trip) => (trip.id === remote.id ? remote : trip)) });
            return;
          }
          const busy = (this.pending.get(`trip:${remote.id}`) ?? 0) > 0;
          this.set({ trips: this.state.trips.map((trip) => (trip.id === remote.id ? merged.trip : trip)) });
          void this.persistTrip(merged.trip);
          if (busy && merged.conflicts.length > 0) {
            this.notice({ kind: 'conflict', message: `다른 탭과 같은 항목을 고쳤어요. 더 나중에 고친 내용으로 맞췄어요 (${merged.conflicts.length}곳).` });
          }
          return;
        }
        case 'trip-deleted':
          this.savedTrips.delete(message.id);
          this.set({ trips: this.state.trips.filter((trip) => trip.id !== message.id) });
          return;
        case 'photos': {
          const photos = (await this.repo.listPhotos()).flatMap((item) => {
            const parsed = photoMetaSchema.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          });
          this.set({ photos });
          return;
        }
        case 'preferences': {
          const parsed = preferencesSchema.safeParse((await this.repo.getPreferences()) ?? {});
          if (parsed.success) this.set({ preferences: parsed.data });
          return;
        }
        case 'shared': {
          const shared = (await this.repo.listShared()).flatMap((item) => {
            const parsed = sharedItinerarySchema.safeParse(item);
            return parsed.success ? [parsed.data] : [];
          });
          this.set({ shared });
          return;
        }
        case 'reset':
          await this.reloadAll();
          return;
      }
    } catch (error) {
      console.warn('[store] sync failed', error);
    }
  }

  // ───────────── 쓰기 큐 ─────────────

  /**
   * 같은 key의 쓰기는 순서대로 실행해요. 실패하면 rollback을 부르고 알려요.
   */
  private enqueue(key: string, write: () => Promise<void>, rollback: () => void, done?: () => void): Promise<void> {
    this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    this.set({ save: 'saving' });
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(write)
      .then(
        () => {
          done?.();
          this.finish(key, true);
        },
        (error: unknown) => {
          console.warn('[store] write failed', key, error);
          rollback();
          this.finish(key, false);
          this.notice(
            isQuotaError(error)
              ? { kind: 'quota', message: '기기 저장 공간이 부족해서 저장하지 못했어요. 방금 변경은 되돌렸고, 이전 기록은 그대로예요.' }
              : { kind: 'save-failed', message: '저장하지 못했어요. 방금 변경은 되돌렸고, 이전 기록은 그대로예요.' },
          );
        },
      );
    this.queues.set(key, next);
    return next;
  }

  private finish(key: string, ok: boolean): void {
    const left = (this.pending.get(key) ?? 1) - 1;
    if (left <= 0) this.pending.delete(key);
    else this.pending.set(key, left);
    const busy = this.pending.size > 0;
    this.set({
      save: ok ? (busy ? 'saving' : 'idle') : 'error',
      failedWrites: ok ? this.state.failedWrites : this.state.failedWrites + 1,
    });
  }

  /** 진행 중인 저장이 모두 끝날 때까지 기다려요 (테스트·내보내기 전) */
  async flush(): Promise<void> {
    await Promise.all([...this.queues.values()].map((queue) => queue.catch(() => undefined)));
  }

  // ───────────── 여행 ─────────────

  /** 화면의 여행을 저장소에 실제로 있는 상태로 되돌려요. */
  private restoreSavedTrip(id: string): void {
    const saved = this.savedTrips.get(id);
    const others = this.state.trips.filter((item) => item.id !== id);
    this.set({ trips: saved ? [...others, saved] : others });
  }

  private persistTrip(trip: Trip): Promise<void> {
    const key = `trip:${trip.id}`;
    return this.enqueue(
      key,
      () => this.repo.putTrip(trip),
      () => {
        // 뒤에 대기 중인 저장이 더 있으면 그 결과에 맡겨요. 마지막 저장까지 실패하면
        // "마지막으로 저장에 성공한 상태"로 되돌려서 화면과 저장소가 어긋나지 않게 해요.
        if ((this.pending.get(key) ?? 1) > 1) return;
        this.restoreSavedTrip(trip.id);
      },
      () => {
        this.savedTrips.set(trip.id, trip);
        this.broadcast({ type: 'trip', id: trip.id });
      },
    );
  }

  getTrip(id: string): Trip | undefined {
    return this.state.trips.find((trip) => trip.id === id);
  }

  /**
   * 새 여행을 넣거나 통째로 바꿔요. 검증에 실패하면 예외를 던져요.
   * 이전 모습과 비교해 없어진 장소·일정·방문 기록·하루 메모는 삭제 표식을 남기고,
   * 다시 들어온 항목(되돌리기)은 표식을 지워요 → 탭·기기 사이 합치기에서 지운 항목이 되살아나지 않아요.
   */
  putTrip(input: Trip): Trip {
    const before = this.getTrip(input.id);
    const now = getNow().toISOString();
    const tracked = recordDeletions(before, input, now);
    const trip = tripSchema.parse({ ...tracked, rev: (before?.rev ?? input.rev ?? 0) + 1, updatedAt: now });
    this.set({ trips: before ? this.state.trips.map((item) => (item.id === trip.id ? trip : item)) : [...this.state.trips, trip] });
    void this.persistTrip(trip);
    return trip;
  }

  /** 여행 하나를 고쳐요. updater는 새 객체를 돌려줘야 해요. */
  updateTrip(id: string, updater: (trip: Trip) => Trip): Trip | undefined {
    const before = this.getTrip(id);
    if (!before) return undefined;
    return this.putTrip(updater(before));
  }

  /** 여행을 지워요. 돌려주는 함수를 부르면 되돌려요 (사진 기록은 지우지 않고 남겨 둬요). */
  removeTrip(id: string): () => void {
    const before = this.getTrip(id);
    if (!before) return () => undefined;
    this.set({ trips: this.state.trips.filter((trip) => trip.id !== id) });
    void this.enqueue(
      `trip:${id}`,
      () => this.repo.deleteTrip(id),
      () => {
        if ((this.pending.get(`trip:${id}`) ?? 1) > 1) return;
        this.restoreSavedTrip(id);
      },
      () => {
        this.savedTrips.delete(id);
        this.broadcast({ type: 'trip-deleted', id });
      },
    );
    return () => {
      if (!this.getTrip(id)) {
        this.set({ trips: [...this.state.trips, before] });
        void this.persistTrip(before);
      }
    };
  }

  // ───────────── 사진 ─────────────

  async addPhoto(meta: PhotoMeta, blobs: PhotoBlobs): Promise<void> {
    const photo = photoMetaSchema.parse(meta);
    this.set({ photos: [...this.state.photos, photo] });
    await this.enqueue(
      `photo:${photo.id}`,
      () => this.repo.putPhoto(photo, blobs),
      () => this.set({ photos: this.state.photos.filter((item) => item.id !== photo.id) }),
      () => this.broadcast({ type: 'photos' }),
    );
  }

  updatePhoto(id: string, patch: Partial<PhotoMeta>): void {
    const before = this.state.photos.find((photo) => photo.id === id);
    if (!before) return;
    const photo = photoMetaSchema.parse({ ...before, ...patch });
    this.set({ photos: this.state.photos.map((item) => (item.id === id ? photo : item)) });
    void this.enqueue(
      `photo:${id}`,
      () => this.repo.putPhoto(photo),
      () => this.set({ photos: this.state.photos.map((item) => (item.id === id ? before : item)) }),
      () => this.broadcast({ type: 'photos' }),
    );
  }

  /**
   * 사진을 화면에서 먼저 빼고, 되돌리기 시간이 지나면 실제로 지워요.
   * 돌려주는 undo()를 부르면 그대로 돌아와요.
   */
  removePhotos(ids: string[], graceMs = 6000): () => void {
    const removed = this.state.photos.filter((photo) => ids.includes(photo.id));
    if (removed.length === 0) return () => undefined;
    this.set({ photos: this.state.photos.filter((photo) => !ids.includes(photo.id)) });
    let undone = false;
    const timer = setTimeout(() => {
      if (undone) return;
      for (const photo of removed) {
        void this.enqueue(
          `photo:${photo.id}`,
          () => this.repo.deletePhoto(photo.id),
          () => this.set({ photos: [...this.state.photos, photo] }),
          () => this.broadcast({ type: 'photos' }),
        );
      }
    }, graceMs);
    return () => {
      undone = true;
      clearTimeout(timer);
      const existing = new Set(this.state.photos.map((photo) => photo.id));
      this.set({ photos: [...this.state.photos, ...removed.filter((photo) => !existing.has(photo.id))] });
    };
  }

  getPhotoBlob(id: string, variant: PhotoVariant): Promise<Blob | undefined> {
    return this.repo.getPhotoBlob(id, variant);
  }

  // ───────────── 설정 ─────────────

  updatePreferences(updater: (preferences: Preferences) => Preferences): void {
    const before = this.state.preferences;
    const preferences = preferencesSchema.parse({ ...updater(before), updatedAt: getNow().toISOString() });
    this.set({ preferences });
    void this.enqueue(
      'preferences',
      () => this.repo.putPreferences(preferences),
      () => this.set({ preferences: before }),
      () => this.broadcast({ type: 'preferences' }),
    );
  }

  // ───────────── 공유 일정 ─────────────

  putShared(input: SharedItinerary): SharedItinerary {
    const shared = sharedItinerarySchema.parse(input);
    const before = this.state.shared.find((item) => item.token === shared.token);
    this.set({ shared: before ? this.state.shared.map((item) => (item.token === shared.token ? shared : item)) : [...this.state.shared, shared] });
    void this.enqueue(
      `shared:${shared.token}`,
      () => this.repo.putShared(shared),
      () => this.set({ shared: before ? this.state.shared.map((item) => (item.token === shared.token ? before : item)) : this.state.shared.filter((item) => item.token !== shared.token) }),
      () => this.broadcast({ type: 'shared' }),
    );
    return shared;
  }

  removeShared(token: string): () => void {
    const before = this.state.shared.find((item) => item.token === token);
    if (!before) return () => undefined;
    this.set({ shared: this.state.shared.filter((item) => item.token !== token) });
    void this.enqueue(
      `shared:${token}`,
      () => this.repo.deleteShared(token),
      () => this.set({ shared: [...this.state.shared, before] }),
      () => this.broadcast({ type: 'shared' }),
    );
    return () => {
      this.putShared(before);
    };
  }

  // ───────────── 전체 ─────────────

  /** 빈 여행장으로 초기화 (되돌릴 수 없어요 — 부르는 쪽에서 확인창을 띄워요) */
  async clearAll(): Promise<void> {
    await this.flush();
    await this.repo.clearAll();
    // 초기화한 뒤에는 체험용 샘플을 다시 넣지 않아요.
    await this.repo.setMeta(FIRST_RUN_KEY, true);
    // 원본 기록도 다시 옮겨 오지 않게 표시를 남겨요 (원본 자체는 그대로 있어요).
    await this.repo.setMeta(LEGACY_MIGRATED_KEY, true);
    await this.reloadAll();
    this.broadcast({ type: 'reset' });
  }

  /** 여러 여행을 한 번에 넣어요 (가져오기·데모 시드). 기존 여행은 덮어쓰지 않고 id가 같으면 건너뛰어요. */
  async importTrips(trips: Trip[], photos: PhotoMeta[] = [], options: { overwrite?: boolean } = {}): Promise<{ added: number; skipped: number }> {
    await this.flush();
    let added = 0;
    let skipped = 0;
    for (const raw of trips) {
      const parsed = tripSchema.safeParse(raw);
      if (!parsed.success || (!options.overwrite && this.getTrip(parsed.data.id))) {
        skipped += 1;
        continue;
      }
      await this.repo.putTrip(parsed.data);
      added += 1;
    }
    for (const raw of photos) {
      const parsed = photoMetaSchema.safeParse(raw);
      if (parsed.success && !this.state.photos.some((photo) => photo.id === parsed.data.id)) await this.repo.putPhoto(parsed.data);
    }
    await this.reloadAll();
    this.broadcast({ type: 'reset' });
    return { added, skipped };
  }
}
