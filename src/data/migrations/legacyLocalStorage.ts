/**
 * 원본 앱(스키마 v1)의 기록을 새 저장소(스키마 v2)로 한 번 옮겨요.
 *
 * 읽는 곳 (전부 읽기만 해요 — 지우거나 고치지 않아요. 원래 기록이 언제나 되돌아갈 곳이에요)
 * - localStorage `ttotteona:v1:{demo|guest|user:<uuid>}` = `{state, pending, revision, writerId, changeId}`
 * - localStorage `ttotteona:permission-history:v1`
 * - IndexedDB `keyval-store` / `keyval`, 키 `photo:{scope}:{photoId}` → JPEG Blob
 *
 * 규칙
 * - 다 옮기면 `repo.setMeta('legacy-migrated', …)`로 표시해서 다음부터는 건너뛰어요.
 * - 여행을 옮기다 실패하면 표시를 남기지 않고 'failed'를 돌려줘요(다음 실행 때 다시 시도).
 *   이미 들어간 여행은 같은 id라서 다시 시도해도 중복되지 않아요.
 * - 사진 몇 장이 실패하면 'partial' — 표시를 남기지 않아서 다음에 그 사진만 다시 시도해요.
 * - 샘플 여행(`demo-…`)은 옮기지 않아요(새 앱이 자기 샘플을 넣어요). 다만 사용자가 사진을 붙인
 *   샘플 여행은 사용자 기록이 섞인 것이라 샘플 표시(isSample)를 단 채로 옮겨요.
 * - 원본에 "빈 여행장으로 시작"한 기록(여행 0개)만 있으면 `legacyHadEmptyJournal: true` —
 *   부르는 쪽은 첫 실행 샘플을 넣지 않는 게 좋아요.
 */
import { convertLegacyState, isLegacySampleId, mergeLegacyPreferences, readLegacyEnvelope, type LegacyPhotoCandidate, type SkipReason } from '@/domain/legacy';
import { LIMITS, type PhotoMeta, type Trip } from '@/domain/types';
import { getNow } from '@/platform/clock';
import type { AppStore } from '../store';

export const LEGACY_MIGRATED_KEY = 'legacy-migrated';
export const LEGACY_STATE_KEY_RE = /^ttotteona:v1:(demo|guest|user:[0-9a-fA-F-]{36})$/;
export const LEGACY_PERMISSION_KEY = 'ttotteona:permission-history:v1';
export const LEGACY_PHOTO_DB = 'keyval-store';
export const LEGACY_PHOTO_STORE = 'keyval';
const MAX_ENVELOPE_CHARS = 16 * 1024 * 1024;
const THUMB_EDGE = 480;
const IMAGE_TYPES = new Set(['image/jpeg', 'image/png', 'image/webp', 'image/gif', 'image/heic', 'image/heif', '']);

export const LEGACY_MIGRATION_MESSAGES = {
  failed: '이전 기록을 옮기지 못했어요. 원래 기록은 그대로 남아 있어요.',
} as const;

/** localStorage에서 쓰는 부분만 (테스트에서 가짜로 넣을 수 있게) */
export interface LegacyStorageLike {
  readonly length: number;
  key(index: number): string | null;
  getItem(key: string): string | null;
}

export interface ThumbnailResult {
  thumb: Blob;
  width: number;
  height: number;
}

export interface LegacyMigrationDeps {
  /** 기본: window.localStorage. null이면 읽지 않아요. */
  localStorage?: LegacyStorageLike | null;
  /** 기본: window.indexedDB. null이면 사진을 옮기지 않아요(사진 메모는 하루 메모로 옮겨요). */
  indexedDB?: IDBFactory | null;
  now?: () => Date;
  /** 기본: createImageBitmap + canvas. 만들지 못하면 null → 원본을 미리보기로도 써요. */
  makeThumbnail?: (blob: Blob) => Promise<ThumbnailResult | null>;
}

export type LegacyMigrationStatus = 'already-done' | 'nothing-to-migrate' | 'migrated' | 'partial' | 'failed';

export interface LegacyMigrationResult {
  status: LegacyMigrationStatus;
  /** 읽은 저장 범위 (demo, guest, user:<uuid>) */
  scopes: string[];
  tripsImported: number;
  /** 이미 새 저장소에 있어서 건너뛴 여행 (다시 실행한 경우) */
  tripsAlreadyPresent: number;
  samplesSkipped: number;
  photosCopied: number;
  /** 미리보기를 만들지 못해 원본을 미리보기로도 쓴 사진 */
  photosWithoutThumbnail: number;
  /** 원본 IndexedDB에 파일이 없어 옮기지 못한 사진 */
  photosMissing: number;
  /** 저장하다 실패한 사진 (다음 실행 때 다시 시도) */
  photosFailed: number;
  preferencesMigrated: boolean;
  legacyHadEmptyJournal: boolean;
  skipped: SkipReason[];
  /** 화면에 보여 줄 해요체 문장. 보여 줄 게 없으면 빈 문자열 */
  message: string;
}

function result(status: LegacyMigrationStatus, patch: Partial<LegacyMigrationResult> = {}): LegacyMigrationResult {
  return {
    status,
    scopes: [],
    tripsImported: 0,
    tripsAlreadyPresent: 0,
    samplesSkipped: 0,
    photosCopied: 0,
    photosWithoutThumbnail: 0,
    photosMissing: 0,
    photosFailed: 0,
    preferencesMigrated: false,
    legacyHadEmptyJournal: false,
    skipped: [],
    message: status === 'failed' ? LEGACY_MIGRATION_MESSAGES.failed : '',
    ...patch,
  };
}

function defaultLocalStorage(): LegacyStorageLike | null {
  try {
    return typeof localStorage === 'undefined' ? null : localStorage;
  } catch {
    return null; // 사파리 개인 정보 보호 모드 등에서 접근만 해도 예외가 나요.
  }
}

function defaultIndexedDB(): IDBFactory | null {
  try {
    return typeof indexedDB === 'undefined' ? null : indexedDB;
  } catch {
    return null;
  }
}

function scopeRank(scope: string): number {
  if (scope.startsWith('user:')) return 0;
  if (scope === 'guest') return 1;
  return 2;
}

function readKeys(storage: LegacyStorageLike): { scopes: Array<{ scope: string; raw: string | null }>; permissionHistory: unknown } {
  const scopes: Array<{ scope: string; raw: string | null }> = [];
  const count = Math.min(storage.length, 10_000);
  for (let i = 0; i < count; i += 1) {
    const key = storage.key(i);
    const match = key ? LEGACY_STATE_KEY_RE.exec(key) : null;
    if (key && match?.[1]) scopes.push({ scope: match[1], raw: storage.getItem(key) });
  }
  scopes.sort((a, b) => scopeRank(a.scope) - scopeRank(b.scope) || a.scope.localeCompare(b.scope));
  let permissionHistory: unknown;
  try {
    const raw = storage.getItem(LEGACY_PERMISSION_KEY);
    if (raw && raw.length < 10_000) permissionHistory = JSON.parse(raw);
  } catch {
    permissionHistory = undefined;
  }
  return { scopes, permissionHistory };
}

/**
 * 원본 사진 DB를 읽기 전용으로 열어요. DB가 없으면 만들지 않아요
 * (upgradeneeded에서 트랜잭션을 취소하면 새 DB가 생기지 않아요).
 */
export function openLegacyPhotoDb(factory: IDBFactory): Promise<IDBDatabase | null> {
  return new Promise((resolve) => {
    let request: IDBOpenDBRequest;
    try {
      request = factory.open(LEGACY_PHOTO_DB);
    } catch {
      resolve(null);
      return;
    }
    let creating = false;
    request.onupgradeneeded = () => {
      creating = true;
      try {
        request.transaction?.abort();
      } catch {
        /* 이미 끝난 트랜잭션 */
      }
    };
    request.onsuccess = () => {
      const db = request.result;
      if (creating || !db.objectStoreNames.contains(LEGACY_PHOTO_STORE)) {
        db.close();
        resolve(null);
        return;
      }
      resolve(db);
    };
    request.onerror = (event) => {
      event.preventDefault();
      resolve(null);
    };
    request.onblocked = () => resolve(null);
  });
}

function readLegacyBlob(db: IDBDatabase, key: string): Promise<unknown> {
  return new Promise((resolve) => {
    try {
      const request = db.transaction(LEGACY_PHOTO_STORE, 'readonly').objectStore(LEGACY_PHOTO_STORE).get(key);
      request.onsuccess = () => resolve(request.result);
      request.onerror = (event) => {
        event.preventDefault();
        resolve(undefined);
      };
    } catch {
      resolve(undefined);
    }
  });
}

/** 브라우저에서 긴 변 480px JPEG 미리보기를 만들어요. 못 만들면 null. */
export async function browserThumbnail(blob: Blob): Promise<ThumbnailResult | null> {
  try {
    if (typeof createImageBitmap !== 'function') return null;
    const bitmap = await createImageBitmap(blob);
    const { width, height } = bitmap;
    const scale = Math.min(1, THUMB_EDGE / Math.max(width, height, 1));
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    let thumb: Blob | null = null;
    if (typeof OffscreenCanvas !== 'undefined') {
      const canvas = new OffscreenCanvas(w, h);
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, w, h);
      thumb = await canvas.convertToBlob({ type: 'image/jpeg', quality: 0.8 });
    } else if (typeof document !== 'undefined') {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      canvas.getContext('2d')?.drawImage(bitmap, 0, 0, w, h);
      thumb = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, 'image/jpeg', 0.8));
    }
    bitmap.close();
    return thumb ? { thumb, width, height } : null;
  } catch {
    return null;
  }
}

function isUsableBlob(value: unknown): value is Blob {
  return typeof Blob !== 'undefined' && value instanceof Blob && value.size > 0 && value.size <= LIMITS.maxPhotoBytes && IMAGE_TYPES.has(value.type);
}

/**
 * 원본 기록을 옮겨요. 예외를 던지지 않아요 — 결과의 status·message를 화면에 보여 주면 돼요.
 */
export async function migrateLegacyData(store: AppStore, deps: LegacyMigrationDeps = {}): Promise<LegacyMigrationResult> {
  const repo = store.repository;
  const now = (deps.now ?? getNow)();
  const nowIso = now.toISOString();

  try {
    if (await repo.getMeta(LEGACY_MIGRATED_KEY)) return result('already-done');
  } catch (error) {
    console.warn('[legacy] cannot read migration marker', error instanceof Error ? error.name : 'unknown');
    return result('failed');
  }

  const storage = deps.localStorage === undefined ? defaultLocalStorage() : deps.localStorage;
  if (!storage) return result('nothing-to-migrate');

  let keys: ReturnType<typeof readKeys>;
  try {
    keys = readKeys(storage);
  } catch {
    return result('failed');
  }
  if (keys.scopes.length === 0) return result('nothing-to-migrate');

  // 1) 읽고 바꾸기 (순수)
  const skipped: SkipReason[] = [];
  const trips: Trip[] = [];
  const tripIds = new Set<string>();
  const photos: Array<LegacyPhotoCandidate & { scope: string }> = [];
  const scopes: string[] = [];
  let legacyPreferences: unknown;
  let legacyBlocked: unknown;
  let readable = 0;
  let legacyTripCount = 0;
  for (const { scope, raw } of keys.scopes) {
    scopes.push(scope);
    const envelope = readLegacyEnvelope(raw, MAX_ENVELOPE_CHARS);
    if (!envelope.ok) {
      skipped.push({ what: `저장 범위 ${scope}`, reason: envelope.reason });
      continue;
    }
    readable += 1;
    legacyTripCount += Array.isArray(envelope.state.trips) ? envelope.state.trips.length : 0;
    legacyPreferences ??= envelope.state.preferences;
    legacyBlocked ??= envelope.state.blockedAuthors;
    const converted = convertLegacyState(envelope.state, { now: nowIso });
    skipped.push(...converted.skipped.map((item) => ({ ...item, what: `${scope} · ${item.what}` })));
    const photoTrips = new Set(converted.photos.map((photo) => photo.meta.tripId));
    for (const trip of converted.trips) {
      if (tripIds.has(trip.id)) continue; // 같은 여행이 다른 범위에도 있어요 (로그인 전후 복사)
      if (isLegacySampleId(trip.id) && !photoTrips.has(trip.id)) continue;
      tripIds.add(trip.id);
      trips.push(trip);
    }
    for (const photo of converted.photos) {
      if (tripIds.has(photo.meta.tripId) && !photos.some((item) => item.meta.id === photo.meta.id)) photos.push({ ...photo, scope });
    }
  }
  if (readable === 0) return result('failed', { scopes, skipped });
  const samplesSkipped = countSamples(keys.scopes) - trips.filter((trip) => trip.isSample).length;

  // 2) 사진 복사 (원본 DB는 읽기만)
  let photosCopied = 0;
  let photosWithoutThumbnail = 0;
  let photosMissing = 0;
  let photosFailed = 0;
  const copiedByTrip = new Map<string, { id: string; cover: boolean }[]>();
  const knownPhotos = new Set(store.getState().photos.map((photo) => photo.id));
  const factory = deps.indexedDB === undefined ? defaultIndexedDB() : deps.indexedDB;
  const pending = photos.filter((photo) => !knownPhotos.has(photo.meta.id));
  for (const photo of photos) {
    if (knownPhotos.has(photo.meta.id)) remember(copiedByTrip, photo);
  }
  if (pending.length > 0) {
    const db = factory ? await openLegacyPhotoDb(factory) : null;
    try {
      for (const photo of pending) {
        const blob = db ? await readLegacyBlob(db, `photo:${photo.scope}:${photo.legacyId}`) : undefined;
        if (!isUsableBlob(blob)) {
          photosMissing += 1;
          continue;
        }
        const thumb = await (deps.makeThumbnail ?? browserThumbnail)(blob).catch(() => null);
        if (!thumb) photosWithoutThumbnail += 1;
        const meta: PhotoMeta = {
          ...photo.meta,
          size: blob.size,
          ...(thumb ? { width: thumb.width, height: thumb.height } : {}),
        };
        try {
          await repo.putPhoto(meta, { full: blob, thumb: thumb?.thumb ?? blob });
          photosCopied += 1;
          remember(copiedByTrip, photo);
        } catch (error) {
          console.warn('[legacy] photo copy failed', error instanceof Error ? error.name : 'unknown');
          photosFailed += 1;
        }
      }
    } finally {
      db?.close();
    }
  }
  if (photosMissing > 0) skipped.push({ what: `사진 ${photosMissing}장`, reason: '원본 사진 파일을 찾지 못했어요. 사진 메모는 하루 메모로 옮겼어요' });

  // 원본처럼 대표 사진(cover) → 없으면 첫 사진을 여행 커버로
  const withCovers = trips.map((trip) => {
    const list = copiedByTrip.get(trip.id);
    const pick = list?.find((item) => item.cover) ?? list?.[0];
    return pick ? { ...trip, cover: `photo:${pick.id}` } : trip;
  });

  // 3) 여행 넣기
  let imported: { added: number; skipped: number };
  try {
    imported = await store.importTrips(withCovers);
  } catch (error) {
    console.warn('[legacy] trip import failed', error instanceof Error ? error.name : 'unknown');
    try {
      await store.reloadAll();
    } catch {
      /* 화면 상태만 못 맞췄어요 */
    }
    return result('failed', { scopes, skipped, photosCopied, photosMissing, photosFailed });
  }

  // 4) 설정 (새 앱에서 한 번도 고치지 않았을 때만)
  let preferencesMigrated = false;
  const current = store.getState().preferences;
  if (current.updatedAt === '1970-01-01T00:00:00.000Z') {
    const merged = mergeLegacyPreferences(current, { preferences: legacyPreferences, blockedAuthors: legacyBlocked, permissionHistory: keys.permissionHistory });
    if (JSON.stringify(merged) !== JSON.stringify(current)) {
      try {
        store.updatePreferences(() => merged);
        await store.flush();
        preferencesMigrated = store.getState().preferences.updatedAt !== current.updatedAt;
      } catch {
        preferencesMigrated = false;
      }
    }
  }

  const status: LegacyMigrationStatus = photosFailed > 0 ? 'partial' : 'migrated';
  if (status === 'migrated') {
    try {
      await repo.setMeta(LEGACY_MIGRATED_KEY, { at: nowIso, scopes, trips: imported.added, photos: photosCopied });
    } catch {
      /* 표시를 못 남겨도 다음 실행은 같은 id라 중복 없이 끝나요 */
    }
  }

  const tripsImported = imported.added;
  const photoTotal = photosCopied;
  let message = '';
  if (status === 'partial') {
    message = `이전 기록 중 사진 ${photosFailed}장을 옮기지 못했어요. 원래 기록은 그대로 남아 있고, 다음에 다시 시도할게요.`;
  } else if (tripsImported > 0 || photoTotal > 0) {
    message = `이전 또떠나 기록에서 여행 ${tripsImported}개${photoTotal > 0 ? `와 사진 ${photoTotal}장` : ''}을 옮겼어요. 원래 기록도 이 브라우저에 그대로 남아 있어요.`;
  }

  return result(status, {
    scopes,
    tripsImported,
    tripsAlreadyPresent: imported.skipped,
    samplesSkipped: Math.max(0, samplesSkipped),
    photosCopied,
    photosWithoutThumbnail,
    photosMissing,
    photosFailed,
    preferencesMigrated,
    legacyHadEmptyJournal: legacyTripCount === 0,
    skipped,
    message,
  });
}

function remember(map: Map<string, { id: string; cover: boolean }[]>, photo: LegacyPhotoCandidate): void {
  const list = map.get(photo.meta.tripId) ?? [];
  list.push({ id: photo.meta.id, cover: photo.cover });
  map.set(photo.meta.tripId, list);
}

/** 원본에 있던 샘플 여행 수 (범위 사이 중복 제외) */
function countSamples(scopes: Array<{ raw: string | null }>): number {
  const ids = new Set<string>();
  for (const { raw } of scopes) {
    const envelope = readLegacyEnvelope(raw, MAX_ENVELOPE_CHARS);
    if (!envelope.ok || !Array.isArray(envelope.state.trips)) continue;
    for (const trip of envelope.state.trips) {
      const id = typeof trip === 'object' && trip !== null ? (trip as { id?: unknown }).id : undefined;
      if (isLegacySampleId(id)) ids.add(id as string);
    }
  }
  return ids.size;
}
