/**
 * 백업 내보내기·가져오기 (UI 없음). 설정 화면이 이 함수들만 불러요.
 *
 * - exportBackup: 지금 상태 → 새 형식 JSON 파일. 이상한 여행 하나 때문에 전체가 실패하지 않아요(원본 B3).
 *   커버·장소 이미지 참조도 그대로 담아요(원본 B4). 사진 파일(바이너리)은 담지 않아요.
 * - exportBackupZip: 같은 JSON(photosIncluded: true) + 사진 파일을 ZIP 하나로 (photoArchive.ts, P27).
 * - parseBackupFile: 파일을 믿지 않고 읽어요. 앞 바이트로 ZIP/JSON을 구분하고(확장자는 보지 않아요),
 *   JSON 8MB·ZIP 2GB·사진 20MB 한도, JSON 오류, 새 형식 / 원본 형식 / 다른 앱 형식 구분, 항목별 검증과 건너뛴 이유.
 * - applyBackup: append(기본)는 기존 여행을 절대 덮어쓰지 않아요. replace는 초기화 뒤 복원할 때만.
 *   ZIP이면 사진 파일도 store.addPhoto로 되살려요(SHA-256 hash로 중복 확인, append에서 이름 바꾼 여행은 사진 id도 새로).
 */
import type { AppState, AppStore } from '@/data/store';
import { dateInTimeZone, deviceTimeZone } from '@/domain/date';
import { LEGACY_BACKUP_FORMAT, LEGACY_SCHEMA_VERSION, type SkipReason, convertLegacyTrips } from '@/domain/legacy';
import {
  LIMITS,
  SCHEMA_VERSION,
  type Backup,
  type PhotoMeta,
  type Preferences,
  type Trip,
  newId,
  photoMetaSchema,
  preferencesSchema,
  tripSchema,
} from '@/domain/types';
import { getNow } from '@/platform/clock';
import {
  ARCHIVE_LIMITS,
  ArchiveError,
  type ArchivePhotoFiles,
  type ArchiveProgress,
  type PhotoBlobGetter,
  buildPhotoArchive,
  openPhotoArchive,
  readArchivePhoto,
  sumPhotoBytes,
  yieldToUi,
} from './photoArchive';
import { photoIdOf, sanitizeImageRef, sanitizeTrip } from './sanitize';
import { looksLikeZip } from './zip';
import { PROFILE_PHOTO_TRIP_ID, defaultPreferences } from '@/domain/types';

export type { SkipReason } from '@/domain/legacy';

export const BACKUP_APP = 'ttotteona';
export const MAX_BACKUP_BYTES = LIMITS.maxImportBytes;
const MAX_TRIPS = 2000;
const MAX_LEGACY_TRIPS = 1000;
const MAX_PHOTOS = 100_000;
const IMPORTED_SUFFIX = ' (가져옴)';
export { PROFILE_PHOTO_TRIP_ID };
export const MAX_BACKUP_ZIP_BYTES = ARCHIVE_LIMITS.maxArchiveBytes;

export const BACKUP_MESSAGES = {
  tooLarge: '기록 파일은 8MB 이하로 선택해 주세요. 사진 원본은 따로 보관해 주세요.',
  readFailed: '파일을 읽지 못했어요. 지금 기록은 그대로예요.',
  invalidJson: 'JSON 기록 파일을 읽지 못했어요. TripDiary에서 내려받은 백업 파일을 선택해 주세요.',
  otherApp: '다른 앱 형식의 파일이에요. TripDiary 설정에서 내려받은 백업 파일을 선택해 주세요.',
  newerVersion: '더 새로운 버전의 TripDiary에서 만든 파일이에요. 앱을 새로고침한 뒤 다시 시도해 주세요.',
  unsupportedLegacy: '지원하지 않는 기록 파일이에요. 이전 버전(또떠나)의 ‘여행 기록 백업’에서 내려받은 파일을 선택해 주세요.',
  empty: '이 파일에는 가져올 여행 기록이 없어요.',
  noValidTrips: '파일 안의 여행을 하나도 읽지 못했어요. 지금 기록은 그대로예요.',
  applyFailed: '가져오는 중에 기기에 저장하지 못했어요. 기존 기록은 그대로예요.',
  notParsed: '먼저 백업 파일을 다시 선택해 주세요. 지금 기록은 그대로예요.',
  zipTooLarge: '사진 백업(ZIP)은 2GB 이하만 가져올 수 있어요. 지금 기록은 그대로예요.',
  zipInvalid: 'ZIP 파일을 읽지 못했어요. 파일이 손상됐을 수 있어요. 지금 기록은 그대로예요.',
  zipUnsafe: '안전하지 않은 파일 이름(상위 폴더·절대 경로·중복)이 들어 있어서 열지 않았어요. 지금 기록은 그대로예요.',
  zipNotBackup: 'TripDiary 백업 ZIP이 아니에요. ‘사진까지 함께 내려받기’로 만든 파일을 선택해 주세요.',
  zipJsonTooLarge: 'ZIP 안의 기록 파일(backup.json)이 8MB를 넘어서 가져올 수 없어요. 지금 기록은 그대로예요.',
  zipExportTooLarge: '사진이 많아서 백업 파일이 2GB를 넘어요. 기록은 그대로예요. 오래된 사진을 정리한 뒤 다시 시도해 주세요.',
  zipExportFailed: '사진 백업 파일을 만들지 못했어요. 기록은 그대로예요.',
} as const;

// ───────────────────────── 내보내기 ─────────────────────────

export interface ExportSummary {
  trips: number;
  places: number;
  schedule: number;
  visits: number;
  notes: number;
  /** 사진 정보(메타데이터) 수. JSON에는 사진 파일이 들어 있지 않아요. */
  photos: number;
  /** 사진 파일까지 담았는지 (JSON = false, ZIP = true) */
  photosIncluded: boolean;
  /** 빼고 담은 샘플 여행 수 */
  samplesExcluded: number;
  /** 검증에 걸려 빼고 담은 여행 */
  excluded: SkipReason[];
  bytes: number;
  /** 8MB를 넘어서 이 앱의 가져오기 한도를 넘는지 */
  overImportLimit: boolean;
  /** 해요체 한두 문장 */
  message: string;
}

export interface ExportOptions {
  /** 기본 false: 샘플 여행은 빼요(다시 만들 수 있어요). */
  includeSamples?: boolean;
  now?: Date;
}

export function backupFileName(now: Date = getNow(), extension: 'json' | 'zip' = 'json'): string {
  return `ttotteona-backup-${dateInTimeZone(now, deviceTimeZone())}.${extension}`;
}

interface CollectedBackup {
  backup: Backup;
  trips: Trip[];
  photos: PhotoMeta[];
  excluded: SkipReason[];
  samplesExcluded: number;
}

/** 내보낼 내용을 모아요. withProfilePhoto면 프로필 배경 사진 정보도 넣어요(ZIP 전용). */
function collectBackup(state: AppState, options: ExportOptions, withProfilePhoto: boolean): CollectedBackup {
  const now = options.now ?? getNow();
  const trips: Trip[] = [];
  const excluded: SkipReason[] = [];
  let samplesExcluded = 0;
  for (const trip of state.trips) {
    if (trip.isSample && !options.includeSamples) {
      samplesExcluded += 1;
      continue;
    }
    // 이미 검증된 상태지만, 한 여행이 깨져 있어도 나머지는 내보내요.
    const parsed = tripSchema.safeParse(trip);
    if (parsed.success) trips.push(parsed.data);
    else excluded.push({ what: `여행 ‘${String((trip as { name?: unknown }).name ?? '').slice(0, 60)}’`, reason: '저장된 형식이 맞지 않아 빼고 담았어요' });
  }
  const tripIds = new Set(trips.map((trip) => trip.id));
  const avatarId = withProfilePhoto ? photoIdOf(state.preferences.avatar) : undefined;
  const photos: PhotoMeta[] = [];
  for (const photo of state.photos) {
    const profile = photo.tripId === PROFILE_PHOTO_TRIP_ID && photo.id === avatarId;
    if (!tripIds.has(photo.tripId) && !profile) continue;
    const parsed = photoMetaSchema.safeParse(photo);
    if (parsed.success) photos.push(parsed.data);
  }
  const prefs = preferencesSchema.safeParse(state.preferences);
  const backup: Backup = {
    app: BACKUP_APP,
    schemaVersion: SCHEMA_VERSION,
    exportedAt: now.toISOString(),
    trips,
    photos,
    ...(prefs.success ? { preferences: prefs.data } : {}),
  };
  return { backup, trips, photos, excluded, samplesExcluded };
}

function summarize(collected: CollectedBackup, bytes: number, jsonBytes: number, photosIncluded: boolean, lead: string[]): ExportSummary {
  const { trips, photos, excluded, samplesExcluded } = collected;
  const count = (pick: (trip: Trip) => number) => trips.reduce((sum, trip) => sum + pick(trip), 0);
  const overImportLimit = jsonBytes > MAX_BACKUP_BYTES;
  const parts = [...lead];
  if (samplesExcluded > 0) parts.push(`샘플 여행 ${samplesExcluded}개는 뺐어요.`);
  if (excluded.length > 0) parts.push(`형식이 맞지 않는 여행 ${excluded.length}개는 빼고 담았어요.`);
  if (overImportLimit) parts.push('기록이 8MB를 넘어서 다시 가져오려면 나눠야 할 수 있어요.');
  return {
    trips: trips.length,
    places: count((trip) => trip.places.length),
    schedule: count((trip) => trip.schedule.length),
    visits: count((trip) => trip.visits.length),
    notes: count((trip) => trip.notes.length),
    photos: photos.length,
    photosIncluded,
    samplesExcluded,
    excluded,
    bytes,
    overImportLimit,
    message: parts.join(' '),
  };
}

/** 기록만 담은 JSON 백업. 사진 파일은 들어가지 않아요(사진까지는 exportBackupZip). */
export function exportBackup(state: AppState, options: ExportOptions = {}): { blob: Blob; fileName: string; summary: ExportSummary } {
  const now = options.now ?? getNow();
  const collected = collectBackup(state, { ...options, now }, false);
  const json = JSON.stringify(collected.backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const lead = [
    collected.trips.length > 0 ? `여행 ${collected.trips.length}개와 사진 정보 ${collected.photos.length}개를 담았어요.` : '담을 여행이 없어서 설정만 담았어요.',
    '사진 파일은 들어가지 않으니 사진까지 보관하려면 ‘사진까지 함께 내려받기’를 써 주세요.',
  ];
  return { blob, fileName: backupFileName(now), summary: summarize(collected, blob.size, blob.size, false, lead) };
}

// ───────────────────────── 사진까지 담은 ZIP ─────────────────────────

export interface ZipExportSummary extends ExportSummary {
  photosIncluded: true;
  /** 사진 파일까지 담은 사진 수 */
  photoFiles: number;
  /** 이 기기에 파일이 없어 정보만 담은 사진 수 */
  photosWithoutFile: number;
}

export interface ZipExportOptions extends ExportOptions {
  /** 사진 한 장을 담을 때마다 불러요 ("사진 120 / 500장 담는 중") */
  onProgress?: (progress: ArchiveProgress) => void;
  signal?: AbortSignal;
  /** 테스트용: ZIP 최대 크기 (기본 2GB) */
  maxBytes?: number;
}

export interface ZipEstimate {
  /** 담을 사진 정보 수 */
  photos: number;
  /** 그중 이 기기에 파일이 있는 사진 수 */
  withFile: number;
  /** 예상 크기(바이트): 사진 파일 크기 합 + 기록 JSON + ZIP 머리 */
  bytes: number;
  /** 2GB 한도를 넘는지 */
  overLimit: boolean;
}

/** 만들기 전에 보여 줄 예상 크기. 사진 파일 크기(사본 + 썸네일)를 더해요. 사진 내용은 읽지 않아요. */
export async function estimateBackupZip(state: AppState, getBlob: PhotoBlobGetter, options: ExportOptions & { signal?: AbortSignal } = {}): Promise<ZipEstimate> {
  const collected = collectBackup(state, options, true);
  const jsonBytes = new TextEncoder().encode(JSON.stringify(collected.backup, null, 2)).length;
  const { bytes, withFile } = await sumPhotoBytes(collected.photos.map((photo) => photo.id), getBlob, options.signal);
  const total = bytes + jsonBytes + 200;
  return { photos: collected.photos.length, withFile, bytes: total, overLimit: total > MAX_BACKUP_ZIP_BYTES };
}

/**
 * 기록 JSON(photosIncluded: true) + 사진 파일 → ZIP 하나. 사진은 한 장씩 담고 사이사이 화면에 양보해요.
 * 실패하면 ZipError(too-large 등) 또는 AbortError를 던져요. 저장된 기록은 건드리지 않아요.
 */
export async function exportBackupZip(
  state: AppState,
  getBlob: PhotoBlobGetter,
  options: ZipExportOptions = {},
): Promise<{ blob: Blob; fileName: string; summary: ZipExportSummary }> {
  const now = options.now ?? getNow();
  const collected = collectBackup(state, { ...options, now }, true);
  const json = JSON.stringify({ ...collected.backup, photosIncluded: true }, null, 2);
  const built = await buildPhotoArchive(
    json,
    collected.photos.map((photo) => photo.id),
    getBlob,
    { onProgress: options.onProgress, signal: options.signal, modified: now, maxBytes: options.maxBytes },
  );
  const jsonBytes = new TextEncoder().encode(json).length;
  const lead = [
    collected.trips.length > 0
      ? `여행 ${collected.trips.length}개와 사진 ${built.photoFiles}장을 사진 파일까지 ZIP 하나에 담았어요.`
      : `담을 여행이 없어서 설정${built.photoFiles > 0 ? `과 사진 ${built.photoFiles}장` : ''}만 담았어요.`,
  ];
  if (built.missing.length > 0) lead.push(`사진 ${built.missing.length}장은 이 기기에 파일이 없어 정보만 담았어요.`);
  const summary = summarize(collected, built.blob.size, jsonBytes, true, lead);
  return {
    blob: built.blob,
    fileName: backupFileName(now, 'zip'),
    summary: { ...summary, photosIncluded: true, photoFiles: built.photoFiles, photosWithoutFile: built.missing.length },
  };
}

// ───────────────────────── 파일 읽기 ─────────────────────────

export type BackupFormat = 'ttotteona-v2' | 'ttotteona-legacy-v1';
export type BackupErrorKind =
  | 'too-large'
  | 'read-failed'
  | 'invalid-json'
  | 'other-app'
  | 'unsupported-version'
  | 'empty'
  | 'no-valid-trips'
  /** ZIP 구조가 깨졌거나 지원하지 않는 형식 */
  | 'invalid-zip'
  /** 경로 조작·절대 경로·중복 이름이 든 ZIP */
  | 'unsafe-zip';

export interface BackupCounts {
  trips: number;
  schedule: number;
  visits: number;
  notes: number;
  photos: number;
  /** 그중 사진 파일까지 들어 있는 사진 수 (JSON은 0) */
  photoFiles: number;
}

/** ZIP으로 가져올 때 사진 파일이 있는 곳 (아직 읽지 않았어요) */
export interface BackupArchive {
  file: Blob;
  /** 사진 id(파일에 적힌 그대로) → ZIP 항목 */
  files: Map<string, ArchivePhotoFiles>;
}

export interface ParsedBackupOk {
  ok: true;
  format: BackupFormat;
  /** 파일 모양: JSON 하나 또는 사진까지 담은 ZIP */
  container: 'json' | 'zip';
  fileName: string;
  exportedAt?: string;
  /** 검증을 통과한, 가져올 준비가 된 여행 */
  trips: Trip[];
  /** 사진 정보. ZIP이면 archive에 사진 파일이 있을 수 있어요. */
  photos: PhotoMeta[];
  archive?: BackupArchive;
  preferences?: Preferences;
  skipped: SkipReason[];
  counts: BackupCounts;
  /** 미리보기에 그대로 보여 줄 해요체 요약 */
  summary: string;
}

export interface ParsedBackupError {
  ok: false;
  kind: BackupErrorKind;
  fileName: string;
  message: string;
  skipped: SkipReason[];
}

export type ParsedBackup = ParsedBackupOk | ParsedBackupError;

function fail(kind: BackupErrorKind, fileName: string, message: string, skipped: SkipReason[] = []): ParsedBackupError {
  return { ok: false, kind, fileName, message, skipped };
}

function isObj(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

async function readText(file: Blob): Promise<string> {
  if (typeof file.text === 'function') return file.text();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(typeof reader.result === 'string' ? reader.result : '');
    reader.onerror = () => reject(reader.error ?? new Error('read failed'));
    reader.readAsText(file);
  });
}

function stripControl(text: string): string {
  return [...text].filter((ch) => {
    const code = ch.charCodeAt(0);
    return code >= 0x20 && code !== 0x7f;
  }).join('');
}

function safeFileLabel(file: Blob): string {
  const name = (file as Partial<File>).name;
  return typeof name === 'string' ? stripControl(name).slice(0, 120) : '';
}

/**
 * 파일 → 가져오기 미리보기. 예외를 던지지 않아요.
 * 앞 4바이트가 ZIP 서명(PK\x03\x04)이면 사진 백업 ZIP으로, 아니면 JSON으로 읽어요(확장자는 보지 않아요).
 */
export async function parseBackupFile(file: File | Blob): Promise<ParsedBackup> {
  const fileName = safeFileLabel(file);
  let zip: boolean;
  try {
    zip = await looksLikeZip(file);
  } catch {
    return fail('read-failed', fileName, BACKUP_MESSAGES.readFailed);
  }
  if (zip) return parseZipBackup(file, fileName);
  if (file.size > MAX_BACKUP_BYTES) return fail('too-large', fileName, BACKUP_MESSAGES.tooLarge);
  let text: string;
  try {
    text = await readText(file);
  } catch {
    return fail('read-failed', fileName, BACKUP_MESSAGES.readFailed);
  }
  return parseBackupText(text, fileName);
}

async function parseZipBackup(file: Blob, fileName: string): Promise<ParsedBackup> {
  if (file.size > MAX_BACKUP_ZIP_BYTES) return fail('too-large', fileName, BACKUP_MESSAGES.zipTooLarge);
  let opened: Awaited<ReturnType<typeof openPhotoArchive>>;
  try {
    opened = await openPhotoArchive(file, MAX_BACKUP_BYTES);
  } catch (error) {
    const kind = error instanceof ArchiveError ? error.kind : 'invalid-zip';
    if (kind === 'too-large') return fail('too-large', fileName, BACKUP_MESSAGES.zipTooLarge);
    if (kind === 'json-too-large') return fail('too-large', fileName, BACKUP_MESSAGES.zipJsonTooLarge);
    if (kind === 'unsafe-zip') return fail('unsafe-zip', fileName, BACKUP_MESSAGES.zipUnsafe);
    if (kind === 'not-backup') return fail('other-app', fileName, BACKUP_MESSAGES.zipNotBackup);
    return fail('invalid-zip', fileName, BACKUP_MESSAGES.zipInvalid);
  }
  const parsed = parseBackupText(opened.json, fileName);
  if (!parsed.ok) return parsed;
  const files = new Map<string, ArchivePhotoFiles>();
  for (const photo of parsed.photos) {
    const found = opened.photos.get(photo.id);
    if (found) files.set(photo.id, found);
  }
  const skipped = [...parsed.skipped];
  if (opened.oversizedPhotos > 0) skipped.push({ what: `사진 파일 ${opened.oversizedPhotos}개`, reason: `한 장에 ${Math.round(ARCHIVE_LIMITS.maxPhotoBytes / (1024 * 1024))}MB를 넘어서 가져오지 않아요` });
  const stray = opened.ignoredEntries + (opened.photos.size - files.size);
  if (stray > 0) skipped.push({ what: `ZIP 안의 파일 ${stray}개`, reason: '백업에 적힌 사진이 아니거나 이름 규칙에 맞지 않아 건너뛰어요' });
  return done(parsed.format, fileName, parsed.trips, parsed.photos, skipped, parsed.preferences, parsed.exportedAt, { file, files });
}

/** 문자열 → 미리보기 (붙여넣기·테스트용). */
export function parseBackupText(text: string, fileName = ''): ParsedBackup {
  if (text.length > MAX_BACKUP_BYTES || new TextEncoder().encode(text).length > MAX_BACKUP_BYTES) {
    return fail('too-large', fileName, BACKUP_MESSAGES.tooLarge);
  }
  let data: unknown;
  try {
    data = JSON.parse(text.charCodeAt(0) === 0xfeff ? text.slice(1) : text);
  } catch {
    return fail('invalid-json', fileName, BACKUP_MESSAGES.invalidJson);
  }
  if (!isObj(data)) return fail('other-app', fileName, BACKUP_MESSAGES.otherApp);
  if (data.app === BACKUP_APP) return parseNewFormat(data, fileName);
  if (data.format === LEGACY_BACKUP_FORMAT) return parseLegacyFormat(data, fileName);
  return fail('other-app', fileName, BACKUP_MESSAGES.otherApp);
}

function parseNewFormat(data: Record<string, unknown>, fileName: string): ParsedBackup {
  const version = data.schemaVersion;
  if (typeof version !== 'number' || !Number.isInteger(version) || version < 1) return fail('other-app', fileName, BACKUP_MESSAGES.otherApp);
  if (version > SCHEMA_VERSION) return fail('unsupported-version', fileName, BACKUP_MESSAGES.newerVersion);
  if (!Array.isArray(data.trips)) return fail('other-app', fileName, BACKUP_MESSAGES.otherApp);
  if (data.trips.length === 0) return fail('empty', fileName, BACKUP_MESSAGES.empty);

  const skipped: SkipReason[] = [];
  const trips: Trip[] = [];
  const ids = new Set<string>();
  data.trips.slice(0, MAX_TRIPS).forEach((raw, index) => {
    const result = sanitizeTrip(raw, index);
    skipped.push(...result.skipped);
    if (!result.trip) return;
    if (ids.has(result.trip.id)) {
      skipped.push({ what: `여행 ‘${result.trip.name}’`, reason: '같은 식별자의 여행이 파일에 이미 있어요' });
      return;
    }
    ids.add(result.trip.id);
    trips.push(result.trip);
  });
  if (data.trips.length > MAX_TRIPS) skipped.push({ what: `여행 ${data.trips.length - MAX_TRIPS}개`, reason: `한 번에 ${MAX_TRIPS}개까지 가져올 수 있어요` });

  const photos: PhotoMeta[] = [];
  const photoIds = new Set<string>();
  const rawPhotos = Array.isArray(data.photos) ? data.photos : [];
  // 프로필 배경 사진(사진 백업 ZIP에만 있어요)은 설정의 avatar가 가리키는 한 장만 받아요.
  const avatarId = isObj(data.preferences) && typeof data.preferences.avatar === 'string' ? photoIdOf(data.preferences.avatar) : undefined;
  let badPhotos = 0;
  for (const raw of rawPhotos.slice(0, MAX_PHOTOS)) {
    const parsed = photoMetaSchema.safeParse(raw);
    const owned = parsed.success && (ids.has(parsed.data.tripId) || (parsed.data.tripId === PROFILE_PHOTO_TRIP_ID && parsed.data.id === avatarId));
    if (!parsed.success || !owned || photoIds.has(parsed.data.id)) {
      badPhotos += 1;
      continue;
    }
    photoIds.add(parsed.data.id);
    photos.push(parsed.data);
  }
  if (badPhotos > 0) skipped.push({ what: `사진 정보 ${badPhotos}개`, reason: '형식이 맞지 않거나 속한 여행이 없어요' });

  let preferences: Preferences | undefined;
  if (data.preferences !== undefined) {
    const parsed = preferencesSchema.safeParse(isObj(data.preferences) ? { ...data.preferences, avatar: sanitizeImageRef(data.preferences.avatar) } : data.preferences);
    if (parsed.success) preferences = parsed.data;
    else skipped.push({ what: '설정', reason: '형식이 맞지 않아 가져오지 않아요' });
  }

  if (trips.length === 0) return fail('no-valid-trips', fileName, BACKUP_MESSAGES.noValidTrips, skipped);
  const exportedAt = typeof data.exportedAt === 'string' ? data.exportedAt.slice(0, 40) : undefined;
  return done('ttotteona-v2', fileName, trips, photos, skipped, preferences, exportedAt);
}

function parseLegacyFormat(data: Record<string, unknown>, fileName: string): ParsedBackup {
  if (data.version !== LEGACY_SCHEMA_VERSION || !Array.isArray(data.trips)) return fail('unsupported-version', fileName, BACKUP_MESSAGES.unsupportedLegacy);
  if (data.trips.length === 0) return fail('empty', fileName, BACKUP_MESSAGES.empty);
  // 변환 결과가 가져올 때마다 달라지지 않게, 새로 찍는 시각은 파일에 적힌 만든 시각을 써요 (같은 파일 → 같은 여행).
  const fileTime = typeof data.createdAt === 'string' && Number.isFinite(Date.parse(data.createdAt)) ? new Date(Date.parse(data.createdAt)).toISOString() : undefined;
  const { trips, skipped } = convertLegacyTrips(data.trips, { now: fileTime ?? getNow().toISOString() }, MAX_LEGACY_TRIPS);
  if (trips.length === 0) return fail('no-valid-trips', fileName, BACKUP_MESSAGES.noValidTrips, skipped);
  const exportedAt = typeof data.createdAt === 'string' ? data.createdAt.slice(0, 40) : undefined;
  return done('ttotteona-legacy-v1', fileName, trips, [], skipped, undefined, exportedAt);
}

function done(
  format: BackupFormat,
  fileName: string,
  trips: Trip[],
  photos: PhotoMeta[],
  skipped: SkipReason[],
  preferences: Preferences | undefined,
  exportedAt: string | undefined,
  archive?: BackupArchive,
): ParsedBackupOk {
  const sum = (pick: (trip: Trip) => number) => trips.reduce((total, trip) => total + pick(trip), 0);
  const counts: BackupCounts = {
    trips: trips.length,
    schedule: sum((trip) => trip.schedule.length),
    visits: sum((trip) => trip.visits.length),
    notes: sum((trip) => trip.notes.length),
    photos: photos.length,
    photoFiles: archive?.files.size ?? 0,
  };
  const parts: string[] = [];
  if (format === 'ttotteona-legacy-v1') parts.push('이전 버전(또떠나)에서 만든 백업이에요.');
  parts.push(`여행 ${counts.trips}개 · 일정 ${counts.schedule}개 · 방문 기록 ${counts.visits}개 · 하루 메모 ${counts.notes}개를 가져올 수 있어요.`);
  if (skipped.length > 0) parts.push(`읽지 못한 항목 ${skipped.length}개는 빼고 가져와요.`);
  if (archive) {
    if (counts.photoFiles > 0) parts.push(`사진 ${counts.photoFiles}장은 사진 파일까지 함께 되살려요.`);
    const withoutFile = counts.photos - counts.photoFiles;
    if (withoutFile > 0) parts.push(`사진 정보 ${withoutFile}개는 파일 없이 들어 있어요.`);
  } else if (counts.photos > 0) {
    parts.push(`사진 정보 ${counts.photos}개가 있지만 사진 파일은 백업에 들어 있지 않아요.`);
  }
  return {
    ok: true,
    format,
    container: archive ? 'zip' : 'json',
    fileName,
    ...(exportedAt ? { exportedAt } : {}),
    trips,
    photos,
    ...(archive ? { archive } : {}),
    ...(preferences ? { preferences } : {}),
    skipped,
    counts,
    summary: parts.join(' '),
  };
}

// ───────────────────────── 가져오기 적용 ─────────────────────────

export type ApplyMode = 'append' | 'replace';

export interface ApplyResult {
  ok: boolean;
  mode: ApplyMode;
  /** 새로 들어간 여행 (이름을 바꿔 넣은 것 포함) */
  added: number;
  /** id가 겹쳐서 새 id와 ‘ (가져옴)’ 이름으로 넣은 여행 */
  renamed: number;
  /** replace에서 같은 id 여행을 파일 내용으로 바꾼 수 */
  overwritten: number;
  /** 이미 똑같은 여행이 있어서 건너뛴 수 */
  alreadyPresent: number;
  /** 저장소 검증에 걸려 들어가지 않은 수 */
  failed: number;
  /** 이 기기에 사진 파일이 남아 있어서 함께 연결한 사진 정보 수 */
  photosAdded: number;
  /** 파일이 이 기기에도 백업에도 없는 사진 정보 수 (대부분 "파일 없음"으로 표시해 가져와요) */
  photosWithoutFile: number;
  /** ZIP의 사진 파일로 되살린 사진 수 */
  photosRestored: number;
  /** 이미 이 기기에 있어서(같은 id 또는 같은 여행의 같은 SHA-256) 건너뛴 사진 수 */
  photosAlreadyPresent: number;
  /** ZIP 안 파일이 손상됐거나(CRC) 사진이 아니어서 넣지 못한 수 */
  photosDamaged: number;
  /** 기기에 저장하지 못한 사진 수 (저장 공간 부족 등. 첫 실패에서 멈춰요) */
  photosSaveFailed: number;
  preferencesRestored: boolean;
  /** 토스트에 그대로 쓸 해요체 문장 */
  message: string;
}

export interface ApplyOptions {
  /** ZIP 사진을 한 장 넣을 때마다 불러요 ("사진 120 / 500장 되살리는 중") */
  onProgress?: (progress: ArchiveProgress) => void;
}

const applied = new WeakMap<object, Promise<ApplyResult>>();

/**
 * 미리보기를 확인한 뒤 실제로 넣어요. 같은 parsed 객체로 여러 번 불러도(연타) 한 번만 실행하고
 * 같은 결과를 돌려줘요.
 *
 * - append(기본): 기존 여행은 건드리지 않아요. id가 겹치면 새 id + 이름 뒤 ‘ (가져옴)’.
 *   이미 같은 여행(같은 id·rev·updatedAt)이 있으면 건너뛰어요.
 * - replace: 초기화 뒤 복원용. 같은 id 여행을 파일 내용으로 바꾸고 설정도 되돌려요.
 *   파일에 없는 기존 여행은 지우지 않아요.
 * - ZIP: 사진 파일을 먼저 한 장씩 store.addPhoto로 넣고(CRC·이미지 서명 확인), 실제로 들어간 사진만
 *   여행 커버·장소 이미지(`photo:<id>`)로 남겨요. 사진 id는 그대로 쓰되, append에서 이름을 바꿔 넣은
 *   여행의 사진과 id가 겹치는 사진은 새 id를 받고 참조도 같이 바뀌어요. 같은 여행에 같은 SHA-256 사진이
 *   이미 있으면 건너뛰어요.
 */
/** 이름·테마·알림 등 사용자가 바꾼 설정이 하나도 없는 상태인지 (updatedAt은 빼고 기본값과 비교) */
function isUntouchedPreferences(current: Preferences): boolean {
  const { updatedAt: _a, ...now } = current;
  const { updatedAt: _b, ...base } = defaultPreferences();
  void _a;
  void _b;
  return JSON.stringify(now) === JSON.stringify(base);
}

export function applyBackup(store: AppStore, parsed: ParsedBackup, mode: ApplyMode = 'append', options: ApplyOptions = {}): Promise<ApplyResult> {
  const existing = applied.get(parsed);
  if (existing) return existing;
  const run = runApply(store, parsed, mode, options);
  applied.set(parsed, run);
  return run;
}

function emptyResult(mode: ApplyMode, message: string): ApplyResult {
  return {
    ok: false,
    mode,
    added: 0,
    renamed: 0,
    overwritten: 0,
    alreadyPresent: 0,
    failed: 0,
    photosAdded: 0,
    photosWithoutFile: 0,
    photosRestored: 0,
    photosAlreadyPresent: 0,
    photosDamaged: 0,
    photosSaveFailed: 0,
    preferencesRestored: false,
    message,
  };
}

interface QueuedPhoto {
  /** 이미 있는 "파일 없음" 사진에 파일만 채우는 항목 */
  fill?: boolean;
  sourceId: string;
  meta: PhotoMeta;
  files: ArchivePhotoFiles;
}

async function runApply(store: AppStore, parsed: ParsedBackup, mode: ApplyMode, options: ApplyOptions): Promise<ApplyResult> {
  if (!parsed.ok) return emptyResult(mode, BACKUP_MESSAGES.notParsed);
  await store.flush();
  const state = store.getState();
  const current = new Map(state.trips.map((trip) => [trip.id, trip] as const));
  const knownPhotos = new Map(state.photos.map((photo) => [photo.id, photo] as const));

  // 사진 정보는 파일이 없어도 가져오되 "파일 없음"으로 표시해요 (앨범에는 자리 표시가 나와요).
  const keptTripIds = new Set<string>();
  /** 파일 속 여행 id → 이 기기에서의 여행 id (그대로 / 새 id / 이미 있는 여행) */
  const tripTarget = new Map<string, string>();
  const toImport: Trip[] = [];
  let renamed = 0;
  let alreadyPresent = 0;
  let overwritten = 0;
  for (const source of parsed.trips) {
    const trip = structuredClone(source);
    const mine = current.get(trip.id);
    // 원본 형식은 같은 id면 같은 여행으로 봐요 (원본 앱에서 옮겨 온 여행을 같은 백업으로 다시 가져와도 한 벌만 있어요).
    const sameLegacy = !!mine && mode === 'append' && parsed.format === 'ttotteona-legacy-v1';
    if (mine && (sameLegacy || (mine.rev === trip.rev && mine.updatedAt === trip.updatedAt))) {
      alreadyPresent += 1;
      tripTarget.set(source.id, source.id);
      continue;
    }
    if (mine && mode === 'append') {
      trip.id = newId('trip');
      trip.name = `${trip.name.slice(0, LIMITS.tripName - IMPORTED_SUFFIX.length)}${IMPORTED_SUFFIX}`;
      renamed += 1;
    } else {
      keptTripIds.add(trip.id);
      if (mine) overwritten += 1;
    }
    tripTarget.set(source.id, trip.id);
    toImport.push(trip);
  }

  // 프로필 배경 사진: replace는 설정과 함께, append는 지금 프로필 사진이 비어 있을 때만 되살려요.
  const avatarId = photoIdOf(parsed.preferences?.avatar);
  const wantAvatar = !!avatarId && (mode === 'replace' || !state.preferences.avatar);

  const archive = parsed.archive;
  const linked: PhotoMeta[] = [];
  const queue: QueuedPhoto[] = [];
  /** 파일 속 사진 id → 이 기기에서의 사진 id (바뀌었거나 같은 사진으로 합쳐진 경우) */
  const idMap = new Map<string, string>();
  const hashOwner = new Map<string, string>();
  for (const photo of state.photos) if (photo.hash) hashOwner.set(`${photo.tripId}|${photo.hash}`, photo.id);
  let photosWithoutFile = 0;
  /** 정보만 가져와 "파일 없음"으로 표시한 사진 수 */
  let photosInfoOnly = 0;
  let photosAlreadyPresent = 0;
  for (const photo of parsed.photos) {
    const profile = photo.tripId === PROFILE_PHOTO_TRIP_ID;
    if (profile && (!wantAvatar || photo.id !== avatarId)) continue;
    const files = archive?.files.get(photo.id);
    if (!files) {
      // 파일 없는 사진 정보(JSON 백업): 정보와 일정 연결은 그대로 가져오고 "파일 없음"으로 표시해요.
      // 이 기기에 같은 사진 파일이 남아 있으면 그 파일에 이어 붙이고, 나중에 사진 백업(ZIP)을 가져오면 파일이 채워져요.
      if (profile) {
        if (knownPhotos.has(photo.id)) continue;
        let profileBlob: Blob | undefined;
        try {
          profileBlob = await store.getPhotoBlob(photo.id, 'full');
        } catch {
          profileBlob = undefined;
        }
        if (profileBlob) linked.push(photo);
        else photosWithoutFile += 1;
        continue;
      }
      const target = tripTarget.get(photo.tripId);
      if (!target) {
        photosWithoutFile += 1;
        continue;
      }
      const local = knownPhotos.get(photo.id);
      const movedTrip = target !== photo.tripId;
      if (local && !movedTrip && local.tripId === target) continue;
      const hashKey = photo.hash ? `${target}|${photo.hash}` : '';
      const owner = hashKey ? hashOwner.get(hashKey) : undefined;
      if (owner) {
        photosAlreadyPresent += 1;
        idMap.set(photo.id, owner);
        continue;
      }
      const id = movedTrip || local ? newId('ph') : photo.id;
      if (hashKey) hashOwner.set(hashKey, id);
      let blob: Blob | undefined;
      if (!movedTrip && !local) {
        try {
          blob = await store.getPhotoBlob(photo.id, 'full');
        } catch {
          blob = undefined;
        }
      }
      const { fileMissing: _flag, ...clean } = photo;
      void _flag;
      linked.push(blob ? { ...clean, id, tripId: target } : { ...clean, id, tripId: target, fileMissing: true });
      if (id !== photo.id) idMap.set(photo.id, id);
      if (!blob) {
        photosWithoutFile += 1;
        photosInfoOnly += 1;
      }
      continue;
    }
    const target = profile ? PROFILE_PHOTO_TRIP_ID : tripTarget.get(photo.tripId);
    if (!target) {
      photosWithoutFile += 1;
      continue;
    }
    const local = knownPhotos.get(photo.id);
    const movedTrip = target !== photo.tripId;
    if (local && !movedTrip && local.tripId === target) {
      if (local.fileMissing) {
        // 정보만 있던 사진: 같은 id에 파일을 채워요.
        queue.push({ sourceId: photo.id, meta: { ...photo, ...local }, files, fill: true });
        continue;
      }
      photosAlreadyPresent += 1;
      continue;
    }
    const hashKey = photo.hash ? `${target}|${photo.hash}` : '';
    const owner = hashKey ? hashOwner.get(hashKey) : undefined;
    if (owner) {
      photosAlreadyPresent += 1;
      idMap.set(photo.id, owner);
      continue;
    }
    const id = movedTrip || local ? newId('ph') : photo.id;
    if (hashKey) hashOwner.set(hashKey, id);
    queue.push({ sourceId: photo.id, meta: { ...photo, id, tripId: target }, files });
  }

  const restoredIds: string[] = [];
  let photosDamaged = 0;
  let photosSaveFailed = 0;
  if (archive && queue.length > 0) {
    options.onProgress?.({ done: 0, total: queue.length });
    for (let index = 0; index < queue.length; index += 1) {
      const item = queue[index] as QueuedPhoto;
      if (photosSaveFailed > 0) {
        // 저장이 한 번 실패하면(대개 저장 공간 부족) 더 시도하지 않아요. 실패 알림도 한 번만 떠요.
        photosSaveFailed += 1;
      } else {
        const read = await readArchivePhoto(archive.file, item.files);
        if (!read.ok) photosDamaged += 1;
        else {
          try {
            if (item.fill) await store.attachPhotoFiles(item.meta.id, { full: read.full, thumb: read.thumb });
            else await store.addPhoto(item.meta, { full: read.full, thumb: read.thumb });
          } catch {
            /* 아래에서 실제로 들어갔는지 봐요 */
          }
          if (store.getState().photos.some((photo) => photo.id === item.meta.id)) {
            restoredIds.push(item.meta.id);
            if (item.meta.id !== item.sourceId) idMap.set(item.sourceId, item.meta.id);
          } else {
            photosSaveFailed += 1;
          }
        }
      }
      options.onProgress?.({ done: index + 1, total: queue.length });
      await yieldToUi();
    }
  }

  const available = new Set([...knownPhotos.keys(), ...linked.map((photo) => photo.id), ...restoredIds]);
  const fixRef = (ref: string | undefined) => {
    const id = photoIdOf(ref);
    if (!id) return ref;
    const mapped = idMap.get(id);
    if (mapped && available.has(mapped)) return `photo:${mapped}`;
    return available.has(id) ? ref : undefined;
  };
  const prepared = toImport.map((trip) => ({
    ...trip,
    cover: fixRef(trip.cover),
    lodging: trip.lodging ? { ...trip.lodging, image: fixRef(trip.lodging.image) } : undefined,
    places: trip.places.map((place) => ({ ...place, image: fixRef(place.image) })),
    // 다이어리에 붙인 사진도 이 기기에서 바뀐 사진 id를 따라가요
    ...(trip.decor ? { decor: { ...trip.decor, items: trip.decor.items.map((item) => (item.k === 'photo' ? { ...item, ref: idMap.get(item.ref) ?? item.ref } : item)) } } : {}),
  }));

  let imported: { added: number; skipped: number };
  try {
    imported = await store.importTrips(prepared, linked, { overwrite: mode === 'replace' });
  } catch (error) {
    console.warn('[backup] import failed', error instanceof Error ? error.name : 'unknown');
    try {
      await store.reloadAll();
    } catch {
      /* 화면 상태만 못 맞췄어요. 저장소의 기존 기록은 그대로예요. */
    }
    // 여행을 넣지 못했으니 방금 넣은 사진도 거둬요 (남은 기록은 가져오기 전 그대로).
    if (restoredIds.length > 0) store.removePhotos(restoredIds, 0);
    return emptyResult(mode, BACKUP_MESSAGES.applyFailed);
  }

  const { added, skipped: failed } = imported;
  let preferencesRestored = false;
  if (mode === 'replace' && parsed.preferences) {
    const prefs = { ...parsed.preferences, avatar: fixRef(parsed.preferences.avatar) };
    try {
      store.updatePreferences(() => prefs);
      await store.flush();
      preferencesRestored = true;
    } catch {
      preferencesRestored = false;
    }
  } else if (parsed.preferences && isUntouchedPreferences(state.preferences)) {
    // 추가 모드: 이 기기의 설정이 아직 기본값이면 백업의 설정(프로필 이름 등)을 되살려요. 이미 바꾼 설정은 건드리지 않아요.
    // 권한 상태는 브라우저가 정하는 값이라 이 기기 것을 그대로 둬요.
    const backup = parsed.preferences;
    const prefs = { ...backup, avatar: fixRef(backup.avatar) ?? state.preferences.avatar, permissions: state.preferences.permissions };
    try {
      store.updatePreferences(() => prefs);
      await store.flush();
      preferencesRestored = true;
    } catch {
      preferencesRestored = false;
    }
  } else if (wantAvatar && parsed.preferences) {
    const avatar = fixRef(parsed.preferences.avatar);
    if (avatar) {
      try {
        store.updatePreferences((p) => (p.avatar ? p : { ...p, avatar }));
        await store.flush();
      } catch {
        /* 프로필 사진만 못 바꿨어요 */
      }
    }
  }

  const parts: string[] = [];
  if (added > 0) parts.push(mode === 'append' ? `${added}개 여행을 새로 추가했어요. 기존 기록은 그대로예요.` : `${added}개 여행을 복원했어요.`);
  else parts.push('새로 추가한 여행이 없어요. 기존 기록은 그대로예요.');
  if (renamed > 0) parts.push(`같은 여행이 있어서 ${renamed}개는 이름 뒤에 ‘(가져옴)’을 붙여 따로 넣었어요.`);
  if (alreadyPresent > 0) parts.push(`${alreadyPresent}개는 이미 있어서 건너뛰었어요.`);
  if (preferencesRestored && mode === 'append') parts.push('프로필 이름 등 설정도 되살렸어요.');
  if (failed > 0) parts.push(`${failed}개는 형식이 맞지 않아 넣지 못했어요.`);
  if (restoredIds.length > 0) parts.push(`사진 ${restoredIds.length}장을 파일까지 되살렸어요.`);
  if (photosAlreadyPresent > 0) parts.push(`이미 있는 사진 ${photosAlreadyPresent}장은 건너뛰었어요.`);
  if (photosDamaged > 0) parts.push(`사진 ${photosDamaged}장은 파일이 손상됐거나 사진이 아니어서 넣지 못했어요.`);
  if (photosSaveFailed > 0) parts.push(`사진 ${photosSaveFailed}장은 기기에 저장하지 못했어요. 저장 공간을 확인해 주세요.`);
  if (photosInfoOnly > 0) parts.push(`사진 ${photosInfoOnly}장은 파일 없이 정보만 가져왔어요. 사진 백업(ZIP)을 가져오면 파일이 채워져요.`);
  if (photosWithoutFile > photosInfoOnly) parts.push(`사진 ${photosWithoutFile - photosInfoOnly}장은 파일이 없어 옮기지 않았어요.`);
  return {
    ok: true,
    mode,
    added,
    renamed,
    overwritten: mode === 'replace' ? overwritten : 0,
    alreadyPresent,
    failed,
    photosAdded: linked.length,
    photosWithoutFile,
    photosRestored: restoredIds.length,
    photosAlreadyPresent,
    photosDamaged,
    photosSaveFailed,
    preferencesRestored,
    message: parts.join(' '),
  };
}
