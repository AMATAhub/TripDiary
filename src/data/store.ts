/**
 * 앱 상태 저장소. 화면은 이 store(와 hooks.ts)만 쓰고 Repository를 직접 부르지 않아요.
 *
 * - 낙관적 업데이트: 화면 상태를 먼저 바꾸고 뒤에서 저장해요. 저장이 실패하면 그 항목만 되돌리고 알려요.
 * - 탭 동기화: 저장이 끝나면 BroadcastChannel로 알리고, 다른 탭은 그 항목만 다시 읽어요.
 * - 어떤 실패에서도 저장소의 기존 기록을 덮어쓰지 않아요.
 * - 닫기 직전 변경 지키기: 여행·설정·사진 정보 쓰기는 큐에 넣는 순간 마지막 모습을 작은 기록(journal, ./journal.ts)으로 남기고,
 *   저장이 끝나면 지워요. 새로고침·탭 닫기로 쓰기가 끝나지 못했으면 다음 실행 때 첫 화면 전에 넣어요(init → replayJournal).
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
import { decidePhotoReplay, decidePreferencesReplay, decideTripReplay, isJournalExpired } from '@/domain/journal';
import { recordDeletions } from '@/domain/tombstones';
import { stampItemEdits } from '@/domain/itemStamps';
import { getNow } from '@/platform/clock';
import { type JournalEntry, type JournalKind, type StoredJournalEntry, WriteJournal } from './journal';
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

export interface AppStoreOptions {
  /**
   * 닫기 직전 변경 기록. 앱(createAppStore)은 localStorage 기록을 넘기고, 단위 테스트는 보통 넘기지 않아요(기록 없음).
   * 넘기면 기록으로 지킬 수 없는 쓰기(기록 실패)가 남아 있는 동안 beforeunload 경고도 켜요.
   */
  journal?: WriteJournal | null;
}

/** 기록할 쓰기 하나 (enqueue에 같이 넘겨요) */
interface JournalWrite {
  kind: JournalKind;
  id: string;
  op: 'put' | 'delete';
  value?: unknown;
}

export type PhotoSource = (id: string, variant: PhotoVariant) => Promise<Blob | undefined>;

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
  /** 저장소에 실제로 들어 있는 것으로 확인된 사진 정보 (기록의 base — 다음 실행 때 compare-and-set) */
  private savedPhotos = new Map<string, PhotoMeta>();
  private journal: WriteJournal | null;
  private readonly unloadGuard: boolean;
  /** 큐 key → 이 탭이 마지막으로 기록한 쓰기 (entry가 null이면 기록하지 못한 쓰기 → 닫기 경고) */
  private journaled = new Map<string, { seq: number; entry: JournalEntry | null }>();
  /** 이 기기에 파일이 없는 사진을 계정에서 받아 오는 곳 (사진 동기화가 켜져 있을 때만) */
  private photoSource: PhotoSource | null = null;
  private fetching = new Map<string, Promise<Blob | undefined>>();
  /** 지금 고치는 사람(로그인한 계정 id). 항목의 updatedBy로 남아요(같이 편집). 로그인하지 않았으면 null */
  private actor: string | null = null;

  constructor(
    private repo: Repository,
    options: AppStoreOptions = {},
  ) {
    this.journal = options.journal ?? null;
    this.unloadGuard = options.journal !== undefined && options.journal !== null;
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

  /** 로그인한 계정 id를 알려 줘요 (클라우드 동기화가 불러요). 이후 고친 항목에 updatedBy로 남아요. */
  setActor(userId: string | null): void {
    this.actor = userId;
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
      const replayed = await this.runReplay();
      await this.reloadAll();
      this.openChannel();
      replayed.forEach((message) => this.broadcast(message));
      this.watchUnload();
      void this.watchClosingTabs();
      void this.readPersistence();
    } catch (error) {
      console.warn('[store] init failed', error);
      this.set({ status: 'error' });
      this.notice({ kind: 'storage-unavailable', message: '기기 저장소를 열지 못했어요. 지금 만든 기록은 이 탭을 닫으면 사라질 수 있어요.' });
    }
  }

  /** 저장소 구현을 바꿔 끼워요 (IndexedDB 사용 불가 → 메모리). */
  async swapRepository(repo: Repository): Promise<void> {
    this.repo = repo;
    // 메모리 저장소는 탭을 닫으면 사라져요. 남은 기록은 다음에 IndexedDB를 열 수 있을 때를 위해 그대로 두고, 새로 남기지 않아요.
    if (repo.kind === 'memory') this.journal = null;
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
    this.savedPhotos = new Map(photos.map((photo) => [photo.id, photo]));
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

  /** 이미 영구 저장이 허용됐는지만 읽어요 (요청하지 않아요). */
  private async readPersistence(): Promise<void> {
    try {
      if (typeof navigator === 'undefined' || !navigator.storage?.persisted) {
        this.set({ storage: { ...this.state.storage, persisted: null } });
        return;
      }
      if (await navigator.storage.persisted()) this.set({ storage: { ...this.state.storage, persisted: true } });
    } catch {
      this.set({ storage: { ...this.state.storage, persisted: null } });
    }
  }

  private persistenceAsked = false;

  /** 영구 저장 요청은 첫 실제 저장이 끝난 직후에, 세션당 한 번만 해요. */
  private requestPersistenceOnce(): void {
    if (this.persistenceAsked) return;
    this.persistenceAsked = true;
    void this.requestPersistence();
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
          this.savedPhotos = new Map(photos.map((photo) => [photo.id, photo]));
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
  private enqueue(key: string, write: () => Promise<void>, rollback: () => void, done?: () => void, journal?: JournalWrite): Promise<void> {
    const seq = journal ? this.recordJournal(key, journal) : undefined;
    this.pending.set(key, (this.pending.get(key) ?? 0) + 1);
    this.set({ save: 'saving' });
    const previous = this.queues.get(key) ?? Promise.resolve();
    const next = previous
      .catch(() => undefined)
      .then(write)
      .then(
        () => {
          done?.();
          this.settleJournal(key, seq, true);
          this.finish(key, true);
        },
        (error: unknown) => {
          console.warn('[store] write failed', key, error);
          rollback();
          // 되돌린 변경은 다음 실행 때 되살아나면 안 돼요 (뒤에 대기 중인 쓰기가 있으면 그 기록이 남아요).
          this.settleJournal(key, seq, false);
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
    if (ok && this.repo.kind === 'indexeddb') this.requestPersistenceOnce();
    this.set({
      save: ok ? (busy ? 'saving' : 'idle') : 'error',
      failedWrites: ok ? this.state.failedWrites : this.state.failedWrites + 1,
    });
  }

  // ───────────── 닫기 직전 변경 기록 ─────────────

  /** 기록의 base: 여행은 저장소에 있던 rev(없으면 null), 사진은 저장소에 있던 사진 정보(없으면 null) */
  private journalBase(kind: JournalKind, id: string): unknown {
    if (kind === 'trip') return this.savedTrips.get(id)?.rev ?? null;
    if (kind === 'photo') return this.savedPhotos.get(id) ?? null;
    return null;
  }

  private recordJournal(key: string, write: JournalWrite): number | undefined {
    const journal = this.journal;
    if (!journal) return undefined;
    const seq = journal.nextSeq();
    const entry: JournalEntry = {
      v: 1,
      tab: journal.tabId,
      seq,
      at: getNow().toISOString(),
      kind: write.kind,
      id: write.id,
      op: write.op,
      ...(write.value === undefined ? {} : { value: write.value }),
      base: this.journalBase(write.kind, write.id),
    };
    const ok = journal.write(entry);
    this.journaled.set(key, { seq, entry: ok ? entry : null });
    return seq;
  }

  private settleJournal(key: string, seq: number | undefined, ok: boolean): void {
    const journal = this.journal;
    const latest = this.journaled.get(key);
    if (seq === undefined || !latest) return;
    if (latest.seq === seq) {
      this.journaled.delete(key);
      if (journal && latest.entry) journal.remove(latest.entry.kind, latest.entry.id);
      return;
    }
    // 더 나중 쓰기가 아직 대기 중: 방금 저장된 모습이 새 base예요 (다른 탭 삭제·변경 판단이 정확해져요).
    if (ok && journal && latest.entry) {
      const entry = { ...latest.entry, base: this.journalBase(latest.entry.kind, latest.entry.id) };
      const written = journal.write(entry);
      this.journaled.set(key, { seq: latest.seq, entry: written ? entry : null });
    }
  }

  /** 기록으로 지키지 못한 쓰기가 대기 중인지 (그때만 닫기 경고) */
  hasUnjournaledWrites(): boolean {
    if (this.journal === null) return this.repo.kind === 'indexeddb' && this.pending.size > 0;
    return [...this.journaled.values()].some((item) => item.entry === null);
  }

  private watchUnload(): void {
    if (!this.unloadGuard || typeof window === 'undefined') return;
    window.addEventListener('beforeunload', (event) => {
      if (!this.hasUnjournaledWrites()) return;
      event.preventDefault();
      // 오래된 브라우저용 (문구는 브라우저가 정해요)
      event.returnValue = '';
    });
  }

  /** 남은 기록 넣기 (탭끼리 한 번에 하나만) */
  private runReplay(): Promise<SyncMessage[]> {
    return this.journal ? this.journal.exclusiveReplay(() => this.replayJournal()) : Promise.resolve([]);
  }

  /**
   * 시작할 때 열려 있던 다른 탭이 닫히면(잠금이 풀리면) 그 탭이 저장하지 못한 기록을 바로 넣어요.
   * 시작할 때는 아직 닫히는 중인 탭(잠금이 늦게 풀림)의 기록을 건너뛰어서, 이게 없으면 다음 실행까지 기다려야 해요.
   * 넣은 결과는 다른 탭에서 온 변경처럼 이 탭에 합치고(쓰던 변경을 덮지 않아요), 열려 있는 다른 탭에도 알려요.
   */
  private async watchClosingTabs(): Promise<void> {
    const journal = this.journal;
    if (!journal || this.repo.kind !== 'indexeddb') return;
    for (const tab of await journal.otherLiveTabs()) {
      const closed = journal.whenTabClosed(tab);
      if (!closed) continue;
      void closed
        .then(async () => {
          for (const message of await this.runReplay()) {
            await this.handleSync(message);
            this.broadcast(message);
          }
        })
        .catch(() => undefined);
    }
  }

  /**
   * 지난 실행(닫힌 탭)에서 저장하지 못하고 남은 기록을 저장소에 넣어요. 첫 화면 전에 불러요.
   * 다른 탭이 이미 더 새로운 모습을 저장했으면 덮지 않고 합치거나 건너뛰어요(src/domain/journal.ts).
   * 넣지 못한 기록(쓰기 실패)은 남겨 두고 다음 실행 때 다시 시도해요.
   */
  private async replayJournal(): Promise<SyncMessage[]> {
    const journal = this.journal;
    if (!journal || this.repo.kind !== 'indexeddb') return [];
    let entries: StoredJournalEntry[];
    try {
      entries = await journal.orphans();
    } catch {
      return [];
    }
    const messages: SyncMessage[] = [];
    const nowIso = getNow().toISOString();
    // 같은 항목(여러 탭이 남긴 기록)은 기록 시각 순서대로, 다른 항목끼리는 동시에 넣어요 (첫 화면을 덜 기다리게).
    const groups = new Map<string, StoredJournalEntry[]>();
    for (const item of entries) {
      const key = `${item.entry.kind}:${item.entry.id}`;
      groups.set(key, [...(groups.get(key) ?? []), item]);
    }
    await Promise.all(
      [...groups.values()].map(async (group) => {
        for (const { storageKey, entry } of group) {
          if (isJournalExpired(entry.at, nowIso)) {
            journal.removeKey(storageKey);
            continue;
          }
          try {
            const message = await this.replayEntry(entry);
            if (message) messages.push(message);
            journal.removeKey(storageKey);
          } catch (error) {
            console.warn('[store] journal replay failed', entry.kind, error);
          }
        }
      }),
    );
    return messages;
  }

  /** 기록 하나를 넣어요. 검증에 실패한 기록은 넣지 않고 버려요(undefined). */
  private async replayEntry(entry: JournalEntry): Promise<SyncMessage | undefined> {
    switch (entry.kind) {
      case 'trip': {
        const storedRaw = await this.repo.getTrip(entry.id);
        const storedParsed = storedRaw === undefined ? undefined : tripSchema.safeParse(storedRaw);
        if (storedParsed && !storedParsed.success) return undefined; // 읽지 못하는 저장본은 건드리지 않아요
        const stored = storedParsed?.data;
        if (entry.op === 'delete') {
          const decision = decideTripReplay({ op: 'delete', at: entry.at }, stored);
          if (decision.action !== 'delete') return undefined;
          await this.repo.deleteTrip(entry.id);
          return { type: 'trip-deleted', id: entry.id };
        }
        const value = tripSchema.safeParse(entry.value);
        if (!value.success || value.data.id !== entry.id) return undefined;
        const baseRev = typeof entry.base === 'number' ? entry.base : null;
        const decision = decideTripReplay({ op: 'put', value: value.data, baseRev }, stored);
        if (decision.action !== 'put') return undefined;
        await this.repo.putTrip(decision.value);
        return { type: 'trip', id: entry.id };
      }
      case 'preferences': {
        const value = preferencesSchema.safeParse(entry.value);
        if (entry.op !== 'put' || !value.success) return undefined;
        const storedRaw = await this.repo.getPreferences();
        const stored = storedRaw === undefined ? undefined : preferencesSchema.safeParse(storedRaw);
        const decision = decidePreferencesReplay(value.data, stored?.success ? stored.data : undefined);
        if (decision.action !== 'put') return undefined;
        await this.repo.putPreferences(decision.value);
        return { type: 'preferences' };
      }
      case 'photo': {
        const value = photoMetaSchema.safeParse(entry.value);
        if (entry.op !== 'put' || !value.success || value.data.id !== entry.id) return undefined;
        const base = entry.base === null || entry.base === undefined ? null : photoMetaSchema.safeParse(entry.base);
        if (base && !base.success) return undefined;
        const storedRaw = (await this.repo.listPhotos()).find((photo) => (photo as { id?: unknown }).id === entry.id);
        const stored = storedRaw === undefined ? undefined : photoMetaSchema.safeParse(storedRaw);
        if (stored && !stored.success) return undefined;
        const decision = decidePhotoReplay(value.data, base?.data ?? null, stored?.data);
        if (decision.action !== 'put') return undefined;
        await this.repo.putPhoto(decision.value);
        return { type: 'photos' };
      }
    }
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
      { kind: 'trip', id: trip.id, op: 'put', value: trip },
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
    // 바뀐 항목에 누가·언제를 남기고(경비·준비물은 시각도), 없어진 항목은 삭제 표식을 남겨요.
    const tracked = recordDeletions(before, stampItemEdits(before, input, now, this.actor), now);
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
      { kind: 'trip', id, op: 'delete' },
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
      () => {
        this.savedPhotos.set(photo.id, photo);
        this.broadcast({ type: 'photos' });
      },
    );
  }

  /**
   * 파일 없이 정보만 있던 사진(fileMissing)에 사진 파일을 채워요 (사진 백업 ZIP을 가져올 때).
   * 정보는 그대로 두고 표시만 지워요. 실패하면 원래대로 돌아가요.
   */
  async attachPhotoFiles(id: string, blobs: PhotoBlobs): Promise<void> {
    const before = this.state.photos.find((photo) => photo.id === id);
    if (!before) return;
    const { fileMissing: _missing, ...rest } = before;
    void _missing;
    const photo = photoMetaSchema.parse(rest);
    this.set({ photos: this.state.photos.map((item) => (item.id === id ? photo : item)) });
    await this.enqueue(
      `photo:${id}`,
      () => this.repo.putPhoto(photo, blobs),
      () => this.set({ photos: this.state.photos.map((item) => (item.id === id ? before : item)) }),
      () => {
        this.savedPhotos.set(id, photo);
        this.broadcast({ type: 'photos' });
      },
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
      () => {
        this.savedPhotos.set(id, photo);
        this.broadcast({ type: 'photos' });
      },
      { kind: 'photo', id, op: 'put', value: photo },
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
          () => {
            this.savedPhotos.delete(photo.id);
            this.broadcast({ type: 'photos' });
          },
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

  /** 사진 파일. 이 기기에 없고 계정에 있으면 받아서 이 기기에도 남겨요 */
  async getPhotoBlob(id: string, variant: PhotoVariant): Promise<Blob | undefined> {
    const local = await this.repo.getPhotoBlob(id, variant);
    const source = this.photoSource;
    if (local || !source) return local;
    const key = `${id}:${variant}`;
    const running = this.fetching.get(key);
    if (running) return running;
    const fetching = source(id, variant)
      .then(async (blob) => {
        // 기기 저장 공간이 모자라도 화면에는 보여 줘요
        if (blob) await this.repo.putPhotoBlob(id, variant, blob).catch(() => undefined);
        return blob;
      })
      .finally(() => this.fetching.delete(key));
    this.fetching.set(key, fetching);
    return fetching;
  }

  /** 계정에서 사진 파일을 받아 오는 곳을 정해요. 못 읽었던 사진 칸이 다시 읽게 목록도 새로 알려요 */
  setPhotoSource(source: PhotoSource | null): void {
    this.photoSource = source;
    if (source) this.set({ photos: [...this.state.photos] });
  }

  /** 다른 기기에서 넣은 사진의 정보를 한 번에 받아요. 파일은 처음 볼 때 받아요(getPhotoBlob) */
  async receivePhotos(metas: readonly PhotoMeta[]): Promise<void> {
    const have = new Set(this.state.photos.map((photo) => photo.id));
    const fresh = metas.map((meta) => photoMetaSchema.parse(meta)).filter((photo) => !have.has(photo.id));
    if (fresh.length === 0) return;
    const ids = new Set(fresh.map((photo) => photo.id));
    this.set({ photos: [...this.state.photos, ...fresh] });
    await this.enqueue(
      'photos:receive',
      async () => {
        for (const photo of fresh) await this.repo.putPhoto(photo);
      },
      () => this.set({ photos: this.state.photos.filter((photo) => !ids.has(photo.id)) }),
      () => {
        for (const photo of fresh) this.savedPhotos.set(photo.id, photo);
        this.broadcast({ type: 'photos' });
      },
    );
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
      { kind: 'preferences', id: 'preferences', op: 'put', value: preferences },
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
    // 모든 탭의 남은 기록도 버려요 → 초기화한 여행이 다음 실행 때 되살아나지 않아요.
    this.journal?.clearAll(getNow().toISOString());
    this.journaled.clear();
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
