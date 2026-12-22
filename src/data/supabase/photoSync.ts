/**
 * 여행 사진을 내 계정과 맞춰요 (PC에서 넣은 사진이 휴대폰 다이어리에도 똑같이 보이게).
 *
 * 규칙 (base = 이 계정과 마지막으로 맞춘 모습, 기기에 기록):
 * - 이 계정이 동기화하는 여행의 사진만 올려요(샘플·앞 계정·빼 둔 여행은 안 올려요). 로그인한 뒤 넣은 사진은 저절로,
 *   그 전에 이 기기에만 저장한다고 안내하고 넣은 사진은 사용자가 "모두 계정에 저장"을 고른 뒤에 올려요.
 * - 이 기기에 없는 사진은 정보만 먼저 받고, 큰 파일은 처음 볼 때 받아요(AppStore.setPhotoSource).
 * - 정보(메모·날짜·장소)는 칸마다 합쳐요. 같은 칸을 양쪽에서 고쳤으면 이 기기 값을 남겨요.
 * - 맞춘 적 있는 사진이 이 기기에서 사라졌으면 사용자가 지운 것 → 서버에 지운 표식을 남기고 파일을 지워요.
 * - 서버에 지운 표식이 있으면 이 기기에서도 지워요. 행이 그냥 없으면 지운 것으로 보지 않아요(다시 올려요).
 * - 여행을 지우면 그 사진은 서버에서 표식 없이 치워요. 기기의 사진은 두니까, 여행을 되살리면 다시 올라가요.
 */
import { PROFILE_PHOTO_TRIP_ID, type PhotoMeta, photoMetaSchema } from '@/domain/types';
import { getNow } from '@/platform/clock';
import type { PhotoBlobs, PhotoVariant } from '../repository';
import type { AppStore } from '../store';
import { setPhotoSyncStatus } from './photoSyncState';
import type { RemotePhotoHead, RemotePhotos } from './remotePhotos';
import { getCloudStatus, getSyncSession, stableStringify, subscribeCloudStatus } from './sync';

/** 맞춘 사진: 서버 판·파일 경로·그때의 정보. 지운 사진은 판만 */
type PhotoBase = { at: string; path: string; meta: PhotoMeta } | { at: string; gone: true };
type PhotoBaseMap = Record<string, PhotoBase>;
const alive = (entry: PhotoBase | undefined): entry is Extract<PhotoBase, { path: string }> => entry !== undefined && 'path' in entry;

const photoBaseKey = (uid: string) => `cloud:photos:${uid}`;
/** 이 기기에서 이 계정의 사진 저장이 처음 켜진 시각. 이보다 먼저 넣은 사진은 묻고 올려요 */
const sinceKey = (uid: string) => `cloud:photos-since:${uid}`;
/** 지운 여행의 사진을 치우기 전에 기다리는 시간 (여행 지우기 되돌리기) */
const PURGE_AFTER_MS = 60_000;

/** 서버에 두는 정보: "이 기기에 파일 없음" 표시는 기기마다 달라서 빼요 */
export function shareable(photo: PhotoMeta): PhotoMeta {
  const { fileMissing: _missing, ...rest } = photo;
  void _missing;
  return rest;
}

const same = (a: unknown, b: unknown) => stableStringify(a) === stableStringify(b);

/** 칸마다: 이 기기에서 바꾼 칸은 이 기기 값, 나머지는 서버 값 */
export function mergePhoto(base: PhotoMeta | undefined, local: PhotoMeta, remote: PhotoMeta): PhotoMeta {
  if (!base) return remote;
  const out: Record<string, unknown> = { ...remote };
  for (const key of new Set([...Object.keys(base), ...Object.keys(local)]) as Set<keyof PhotoMeta>) {
    if (!same(local[key], base[key])) out[key] = local[key];
  }
  return photoMetaSchema.parse(out);
}

export interface LocalPhotos {
  /** 저장소에 실제로 있는 사진 (읽지 못한 기록의 id도 ids에 있어요 → 지운 것으로 보지 않아요) */
  read(): Promise<{ ids: Set<string>; photos: PhotoMeta[]; tripIds: Set<string> }>;
  /** 이 기기에 있는 파일만 */
  blobs(id: string): Promise<PhotoBlobs | undefined>;
  receive(photos: PhotoMeta[]): Promise<void>;
  /** seen에서 photo로 고쳐요. 그사이 화면에서 또 고쳤거나 지웠으면 아무것도 하지 않고 false */
  update(photo: PhotoMeta, seen: PhotoMeta): Promise<boolean>;
  remove(ids: string[]): Promise<void>;
}

export interface PhotoSyncDeps {
  uid: string;
  local: LocalPhotos;
  remote: RemotePhotos;
  meta: { get<T>(key: string): Promise<T | undefined>; set(key: string, value: unknown): Promise<void> };
  syncedTripIds(): Promise<Set<string>>;
  /** 전에 넣어 둔 사진: 'all' 올려요, 'ask' 아직 묻지 않아 장수만 알려요, 'keep' 그대로 둬요 */
  older(): 'all' | 'ask' | 'keep';
  /** 로그아웃·계정 전환·끄기면 false: 바로 멈춰요 */
  still(): boolean;
  now(): number;
  /** 지금 시각 (사진 createdAt과 같은 시계) */
  clock(): string;
  onProgress?(left: number): void;
}

class Stopped extends Error {}

export class PhotoSync {
  private paths = new Map<string, string>();
  private orphanSince = new Map<string, number>();

  constructor(private deps: PhotoSyncDeps) {}

  /** 이 기기에 파일이 없는 사진을 계정에서 받아요 */
  source = async (id: string, variant: PhotoVariant): Promise<Blob | undefined> => {
    const path = this.paths.get(id);
    return path && this.deps.still() ? this.deps.remote.download(path, variant) : undefined;
  };

  private check(): void {
    if (!this.deps.still()) throw new Stopped();
  }

  /** @returns waiting: 저장할지 물어볼, 전에 넣어 둔 사진 수 */
  async run(): Promise<{ waiting: number; received: string[] }> {
    try {
      return await this.round();
    } catch (error) {
      if (error instanceof Stopped) return { waiting: 0, received: [] };
      throw error;
    }
  }

  private async round(): Promise<{ waiting: number; received: string[] }> {
    const { uid, local, remote, meta } = this.deps;
    const key = photoBaseKey(uid);
    // base를 기기 사진보다 먼저 읽어요: 그사이 다른 탭이 받은 사진을 "지운 사진"으로 보지 않게
    const base: PhotoBaseMap = { ...(await meta.get<PhotoBaseMap>(key)) };
    const save = () => meta.set(key, base);
    let since = await meta.get<string>(sinceKey(uid));
    if (!since) {
      since = this.deps.clock();
      await meta.set(sinceKey(uid), since);
    }
    const from = since;
    const heads = new Map((await remote.heads()).map((head) => [head.id, head]));
    const synced = await this.deps.syncedTripIds();
    const { ids, photos, tripIds } = await local.read();
    this.check();
    const mine = new Map(photos.map((photo) => [photo.id, photo]));
    this.paths = new Map([...heads.values()].flatMap((head) => (head.path ? [[head.id, head.path] as const] : [])));

    const read: RemotePhotoHead[] = [];
    const removeHere: string[] = [];
    const bury: { id: string; tripId: string; path: string }[] = [];
    for (const id of Object.keys(base)) if (!heads.has(id)) delete base[id];
    for (const head of heads.values()) {
      const known = base[head.id];
      if (head.path === null) {
        if (alive(known) && ids.has(head.id)) removeHere.push(head.id);
        base[head.id] = { at: head.at, gone: true };
      } else if (alive(known) && !ids.has(head.id)) {
        bury.push({ id: head.id, tripId: head.tripId, path: head.path });
      } else if (ids.has(head.id) ? !alive(known) || known.at !== head.at : tripIds.has(head.tripId)) {
        read.push(head);
      }
    }

    if (removeHere.length > 0) {
      await local.remove(removeHere);
      for (const id of removeHere) mine.delete(id); // 방금 지운 사진을 아래에서 다시 올리지 않게
    }
    await save();
    for (const photo of bury) {
      this.check();
      base[photo.id] = { at: await remote.bury(photo), gone: true };
      heads.set(photo.id, { ...photo, at: '', path: null });
      this.paths.delete(photo.id);
      await save();
    }

    // 서버에서 새로 생기거나 바뀐 사진
    const metas = read.length > 0 ? await remote.metas(read.map((head) => head.id)) : new Map<string, PhotoMeta>();
    this.check();
    const fresh: PhotoMeta[] = [];
    for (const head of read) {
      const theirs = metas.get(head.id);
      if (!theirs || !head.path) continue;
      const known = base[head.id];
      const here = mine.get(head.id);
      if (!here) {
        if (ids.has(head.id)) continue;
        fresh.push(theirs);
        continue;
      }
      const merged = mergePhoto(alive(known) ? known.meta : undefined, shareable(here), theirs);
      // 파일이 없다는 표시도 지워요: 이제 계정에서 받을 수 있어요
      if (!same(merged, here) && !(await local.update(merged, here))) {
        mine.delete(head.id); // 다음 판에 새 값으로 다시 합쳐요
        continue;
      }
      mine.set(head.id, merged);
      base[head.id] = { at: head.at, path: head.path, meta: theirs };
    }
    // 정말 저장된 사진만 base에 적어요: 저장 공간이 모자라 못 받은 사진을 "여기서 지운 사진"으로 보면 안 돼요
    if (fresh.length > 0) {
      await local.receive(fresh);
      const stored = (await local.read()).ids;
      for (const meta of fresh) {
        const head = heads.get(meta.id);
        if (head?.path && stored.has(meta.id)) base[meta.id] = { at: head.at, path: head.path, meta };
      }
    }
    if (read.length > 0) await save();

    // 이 기기에서 고친 정보
    for (const photo of mine.values()) {
      const known = base[photo.id];
      if (!alive(known) || same(shareable(photo), known.meta)) continue;
      this.check();
      const next = shareable(photo);
      const at = await remote.update(next, known.at);
      if (at === null) continue; // 그사이 서버가 바뀌었어요 → 다음 판에 다시 합쳐요
      base[photo.id] = { ...known, at, meta: next };
      await save();
    }

    await this.purgeDeletedTrips(heads, tripIds, base, save);

    const missing = [...mine.values()].filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID && !photo.fileMissing && synced.has(photo.tripId) && tripIds.has(photo.tripId) && !alive(base[photo.id]) && !heads.get(photo.id)?.path);
    const older = this.deps.older();
    const upload = older === 'all' ? missing : missing.filter((photo) => photo.createdAt > from);
    const waiting = older === 'ask' ? missing.length - upload.length : 0;
    for (const [index, photo] of upload.entries()) {
      this.check();
      this.deps.onProgress?.(upload.length - index);
      const blobs = await local.blobs(photo.id);
      if (!blobs) continue;
      const next = shareable(photo);
      const saved = await remote.add(next, blobs);
      base[photo.id] = { ...saved, meta: next };
      this.paths.set(photo.id, saved.path);
      await save();
    }
    return { waiting, received: fresh.map((photo) => photo.id) };
  }

  private async purgeDeletedTrips(heads: Map<string, RemotePhotoHead>, tripIds: Set<string>, base: PhotoBaseMap, save: () => Promise<void>): Promise<void> {
    const now = this.deps.now();
    const orphans = [...heads.values()].filter((head): head is RemotePhotoHead & { path: string } => head.path !== null && !tripIds.has(head.tripId));
    const trips = new Set(orphans.map((head) => head.tripId));
    for (const id of this.orphanSince.keys()) if (!trips.has(id)) this.orphanSince.delete(id);
    for (const id of trips) if (!this.orphanSince.has(id)) this.orphanSince.set(id, now);
    const due = [...trips].filter((id) => now - (this.orphanSince.get(id) ?? now) >= PURGE_AFTER_MS);
    if (due.length === 0) return;
    const deleted = await this.deps.remote.deletedTrips(due);
    const gone = orphans.filter((head) => deleted.has(head.tripId));
    if (gone.length === 0) return;
    this.check();
    await this.deps.remote.purge(gone);
    for (const { id } of gone) {
      delete base[id];
      heads.delete(id);
      this.paths.delete(id);
    }
    await save();
  }
}

// ═════════════════════════════ 앱 연결 ═════════════════════════════

export function storeLocalPhotos(store: AppStore): LocalPhotos {
  return {
    read: async () => {
      await store.flush();
      const raw = (await store.repository.listPhotos()).filter((photo) => photo.tripId !== PROFILE_PHOTO_TRIP_ID);
      return {
        ids: new Set(raw.map((photo) => photo.id)),
        photos: raw.flatMap((photo) => {
          const parsed = photoMetaSchema.safeParse(photo);
          return parsed.success ? [parsed.data] : [];
        }),
        tripIds: new Set(store.getState().trips.map((trip) => trip.id)),
      };
    },
    blobs: async (id) => {
      const [full, thumb] = await Promise.all([store.repository.getPhotoBlob(id, 'full'), store.repository.getPhotoBlob(id, 'thumb')]);
      return full ? { full, thumb: thumb ?? full } : undefined;
    },
    receive: (photos) => store.receivePhotos(photos),
    update: async (photo, seen) => {
      const before = store.getState().photos.find((item) => item.id === photo.id);
      if (!before || !same(before, seen)) return false;
      // 빠진 칸은 undefined로 넘겨야 지워져요
      const cleared = Object.fromEntries(Object.keys(before).map((key) => [key, undefined]));
      store.updatePhoto(photo.id, { ...cleared, ...photo });
      await store.flush();
      return true;
    },
    remove: async (ids) => {
      store.removePhotos(ids, 0);
      await new Promise((resolve) => setTimeout(resolve, 0));
      await store.flush();
    },
  };
}

const SETTLE_MS = 2_000;
const RETRY_MS = 60_000;
const LOCK = 'tripdiary:photo-sync';

/** 여러 탭이 같은 사진을 함께 올리지 않게 한 탭만 해요 (잠금을 못 쓰는 브라우저는 그냥 해요) */
async function alone(task: () => Promise<void>): Promise<void> {
  if (typeof navigator === 'undefined' || !navigator.locks) return task();
  await navigator.locks.request(LOCK, task);
}

/** 로그인한 계정의 사진 동기화를 켜요 (ProfileSync가 불러요). 돌려주는 함수로 멈춰요 */
export function startPhotoSync(store: AppStore, uid: string): () => void {
  let stopped = false;
  let running = false;
  let again = false;
  let sourced = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  let sync: PhotoSync | null = null;
  const choice = () => store.getState().preferences.photoCloud;
  const still = () => !stopped && choice() !== 'off' && getSyncSession()?.userId === uid && getCloudStatus().issue !== 'account-switch';

  const create = async (): Promise<PhotoSync | null> => {
    const [{ getSupabase }, { SupabaseRemotePhotos }] = await Promise.all([import('./client'), import('./remotePhotos')]);
    const client = await getSupabase();
    if (!client || !still()) return null;
    return new PhotoSync({
      uid,
      local: storeLocalPhotos(store),
      remote: new SupabaseRemotePhotos(client, uid),
      meta: { get: (key) => store.repository.getMeta(key), set: (key, value) => store.repository.setMeta(key, value) },
      syncedTripIds: async () => (await getSyncSession()?.sync.syncedTripIds()) ?? new Set(),
      older: () => (choice() === 'on' ? 'all' : choice() === 'new' ? 'keep' : 'ask'),
      clock: () => getNow().toISOString(),
      still,
      now: () => Date.now(),
      onProgress: (left) => setPhotoSyncStatus({ uploading: left }),
    });
  };

  const run = async () => {
    if (running) {
      again = true;
      return;
    }
    if (!still()) return;
    running = true;
    let retry = false;
    try {
      sync ??= await create();
      const current = sync;
      if (!current) return;
      await alone(async () => {
        const { waiting, received } = await current.run();
        if (!still()) return;
        if (!sourced) {
          sourced = true; // 켤 때 한 번만: 사진 목록을 새로 알려서 못 읽은 사진 칸이 다시 읽어요
          store.setPhotoSource(current.source);
        }
        setPhotoSyncStatus({ active: true, waiting, uploading: 0, failed: false });
        // 작은 사진은 바로 받아 두고, 큰 사진은 처음 볼 때 받아요
        for (const id of received) {
          if (!still()) return;
          await store.getPhotoBlob(id, 'thumb').catch(() => undefined);
        }
      });
    } catch (error) {
      console.warn('[photos] 사진을 계정과 맞추지 못했어요', error);
      retry = true;
      if (still()) setPhotoSyncStatus({ active: true, uploading: 0, failed: true });
    } finally {
      running = false;
      if (again) schedule(SETTLE_MS);
      else if (retry) schedule(RETRY_MS);
      again = false;
    }
  };
  const schedule = (ms: number) => {
    if (stopped) return;
    clearTimeout(timer);
    timer = setTimeout(() => void run(), ms);
  };

  let photos = store.getState().photos;
  let wanted = choice();
  const offStore = store.subscribe(() => {
    const now = store.getState();
    if (now.preferences.photoCloud !== wanted) {
      wanted = now.preferences.photoCloud;
      if (wanted === 'off') {
        sourced = false;
        store.setPhotoSource(null);
        setPhotoSyncStatus(null);
      } else schedule(0);
    }
    if (now.photos !== photos) {
      photos = now.photos;
      schedule(SETTLE_MS);
    }
  });
  // 여행 동기화가 끝날 때마다(5분마다, 화면으로 돌아올 때, 고친 뒤) 사진도 맞춰요
  let synced: string | null = null;
  const onCloud = () => {
    const { lastSyncedAt, state } = getCloudStatus();
    if (state !== 'idle' || lastSyncedAt === synced) return;
    synced = lastSyncedAt;
    schedule(300);
  };
  const offCloud = subscribeCloudStatus(onCloud);
  onCloud();

  return () => {
    stopped = true;
    clearTimeout(timer);
    offStore();
    offCloud();
    store.setPhotoSource(null);
    setPhotoSyncStatus(null);
  };
}
