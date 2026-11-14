/**
 * 백업 내보내기·가져오기 (UI 없음). 설정 화면이 이 함수들만 불러요.
 *
 * - exportBackup: 지금 상태 → 새 형식 JSON 파일. 이상한 여행 하나 때문에 전체가 실패하지 않아요(원본 B3).
 *   커버·장소 이미지 참조도 그대로 담아요(원본 B4). 사진 파일(바이너리)은 담지 않아요.
 * - parseBackupFile: 파일을 믿지 않고 읽어요. 8MB 한도, JSON 오류, 새 형식 / 원본 형식 / 다른 앱 형식 구분,
 *   항목별 검증과 건너뛴 이유.
 * - applyBackup: append(기본)는 기존 여행을 절대 덮어쓰지 않아요. replace는 초기화 뒤 복원할 때만.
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
import { photoIdOf, sanitizeImageRef, sanitizeTrip } from './sanitize';

export type { SkipReason } from '@/domain/legacy';

export const BACKUP_APP = 'ttotteona';
export const MAX_BACKUP_BYTES = LIMITS.maxImportBytes;
const MAX_TRIPS = 2000;
const MAX_LEGACY_TRIPS = 1000;
const MAX_PHOTOS = 100_000;
const IMPORTED_SUFFIX = ' (가져옴)';

export const BACKUP_MESSAGES = {
  tooLarge: '기록 파일은 8MB 이하로 선택해 주세요. 사진 원본은 따로 보관해 주세요.',
  readFailed: '파일을 읽지 못했어요. 지금 기록은 그대로예요.',
  invalidJson: 'JSON 기록 파일을 읽지 못했어요. 또떠나에서 내려받은 백업 파일을 선택해 주세요.',
  otherApp: '다른 앱 형식의 파일이에요. 또떠나 설정에서 내려받은 백업 파일을 선택해 주세요.',
  newerVersion: '더 새로운 버전의 또떠나에서 만든 파일이에요. 앱을 새로고침한 뒤 다시 시도해 주세요.',
  unsupportedLegacy: '지원하지 않는 기록 파일이에요. 또떠나의 ‘여행 기록 백업’에서 내려받은 파일을 선택해 주세요.',
  empty: '이 파일에는 가져올 여행 기록이 없어요.',
  noValidTrips: '파일 안의 여행을 하나도 읽지 못했어요. 지금 기록은 그대로예요.',
  applyFailed: '가져오는 중에 기기에 저장하지 못했어요. 기존 기록은 그대로예요.',
  notParsed: '먼저 백업 파일을 다시 선택해 주세요. 지금 기록은 그대로예요.',
} as const;

// ───────────────────────── 내보내기 ─────────────────────────

export interface ExportSummary {
  trips: number;
  places: number;
  schedule: number;
  visits: number;
  notes: number;
  /** 사진 정보(메타데이터) 수. 사진 파일은 들어 있지 않아요. */
  photos: number;
  photosIncluded: false;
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

export function backupFileName(now: Date = getNow()): string {
  return `ttotteona-backup-${dateInTimeZone(now, deviceTimeZone())}.json`;
}

export function exportBackup(state: AppState, options: ExportOptions = {}): { blob: Blob; fileName: string; summary: ExportSummary } {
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
  const photos: PhotoMeta[] = [];
  for (const photo of state.photos) {
    if (!tripIds.has(photo.tripId)) continue;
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
  const json = JSON.stringify(backup, null, 2);
  const blob = new Blob([json], { type: 'application/json' });
  const count = (pick: (trip: Trip) => number) => trips.reduce((sum, trip) => sum + pick(trip), 0);
  const overImportLimit = blob.size > MAX_BACKUP_BYTES;
  const parts = [
    trips.length > 0 ? `여행 ${trips.length}개와 사진 정보 ${photos.length}개를 담았어요.` : '담을 여행이 없어서 설정만 담았어요.',
    '사진 파일은 들어가지 않으니 원본 사진은 따로 보관해 주세요.',
  ];
  if (samplesExcluded > 0) parts.push(`샘플 여행 ${samplesExcluded}개는 뺐어요.`);
  if (excluded.length > 0) parts.push(`형식이 맞지 않는 여행 ${excluded.length}개는 빼고 담았어요.`);
  if (overImportLimit) parts.push('파일이 8MB를 넘어서 다시 가져오려면 나눠야 할 수 있어요.');
  return {
    blob,
    fileName: backupFileName(now),
    summary: {
      trips: trips.length,
      places: count((trip) => trip.places.length),
      schedule: count((trip) => trip.schedule.length),
      visits: count((trip) => trip.visits.length),
      notes: count((trip) => trip.notes.length),
      photos: photos.length,
      photosIncluded: false,
      samplesExcluded,
      excluded,
      bytes: blob.size,
      overImportLimit,
      message: parts.join(' '),
    },
  };
}

// ───────────────────────── 파일 읽기 ─────────────────────────

export type BackupFormat = 'ttotteona-v2' | 'ttotteona-legacy-v1';
export type BackupErrorKind = 'too-large' | 'read-failed' | 'invalid-json' | 'other-app' | 'unsupported-version' | 'empty' | 'no-valid-trips';

export interface BackupCounts {
  trips: number;
  schedule: number;
  visits: number;
  notes: number;
  photos: number;
}

export interface ParsedBackupOk {
  ok: true;
  format: BackupFormat;
  fileName: string;
  exportedAt?: string;
  /** 검증을 통과한, 가져올 준비가 된 여행 */
  trips: Trip[];
  /** 사진 정보(파일 없음) */
  photos: PhotoMeta[];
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

/** 파일 → 가져오기 미리보기. 예외를 던지지 않아요. */
export async function parseBackupFile(file: File | Blob): Promise<ParsedBackup> {
  const fileName = safeFileLabel(file);
  if (file.size > MAX_BACKUP_BYTES) return fail('too-large', fileName, BACKUP_MESSAGES.tooLarge);
  let text: string;
  try {
    text = await readText(file);
  } catch {
    return fail('read-failed', fileName, BACKUP_MESSAGES.readFailed);
  }
  return parseBackupText(text, fileName);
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
  let badPhotos = 0;
  for (const raw of rawPhotos.slice(0, MAX_PHOTOS)) {
    const parsed = photoMetaSchema.safeParse(raw);
    if (!parsed.success || !ids.has(parsed.data.tripId) || photoIds.has(parsed.data.id)) {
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
  const { trips, skipped } = convertLegacyTrips(data.trips, { now: getNow().toISOString() }, MAX_LEGACY_TRIPS);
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
): ParsedBackupOk {
  const sum = (pick: (trip: Trip) => number) => trips.reduce((total, trip) => total + pick(trip), 0);
  const counts: BackupCounts = {
    trips: trips.length,
    schedule: sum((trip) => trip.schedule.length),
    visits: sum((trip) => trip.visits.length),
    notes: sum((trip) => trip.notes.length),
    photos: photos.length,
  };
  const parts: string[] = [];
  if (format === 'ttotteona-legacy-v1') parts.push('이전 또떠나에서 만든 백업이에요.');
  parts.push(`여행 ${counts.trips}개 · 일정 ${counts.schedule}개 · 방문 기록 ${counts.visits}개 · 하루 메모 ${counts.notes}개를 가져올 수 있어요.`);
  if (skipped.length > 0) parts.push(`읽지 못한 항목 ${skipped.length}개는 빼고 가져와요.`);
  if (counts.photos > 0) parts.push(`사진 정보 ${counts.photos}개가 있지만 사진 파일은 백업에 들어 있지 않아요.`);
  return {
    ok: true,
    format,
    fileName,
    ...(exportedAt ? { exportedAt } : {}),
    trips,
    photos,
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
  /** 파일이 이 기기에 없어 옮기지 않은 사진 정보 수 */
  photosWithoutFile: number;
  preferencesRestored: boolean;
  /** 토스트에 그대로 쓸 해요체 문장 */
  message: string;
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
 */
export function applyBackup(store: AppStore, parsed: ParsedBackup, mode: ApplyMode = 'append'): Promise<ApplyResult> {
  const existing = applied.get(parsed);
  if (existing) return existing;
  const run = runApply(store, parsed, mode);
  applied.set(parsed, run);
  return run;
}

function emptyResult(mode: ApplyMode, message: string): ApplyResult {
  return { ok: false, mode, added: 0, renamed: 0, overwritten: 0, alreadyPresent: 0, failed: 0, photosAdded: 0, photosWithoutFile: 0, preferencesRestored: false, message };
}

async function runApply(store: AppStore, parsed: ParsedBackup, mode: ApplyMode): Promise<ApplyResult> {
  if (!parsed.ok) return emptyResult(mode, BACKUP_MESSAGES.notParsed);
  await store.flush();
  const state = store.getState();
  const current = new Map(state.trips.map((trip) => [trip.id, trip] as const));
  const knownPhotoIds = new Set(state.photos.map((photo) => photo.id));

  // 사진 정보는 이 기기에 파일이 남아 있을 때만 연결해요 (파일 없는 사진 칸이 생기지 않게).
  const keptTripIds = new Set<string>();
  const toImport: Trip[] = [];
  let renamed = 0;
  let alreadyPresent = 0;
  let overwritten = 0;
  for (const source of parsed.trips) {
    const trip = structuredClone(source);
    const mine = current.get(trip.id);
    if (mine && mine.rev === trip.rev && mine.updatedAt === trip.updatedAt) {
      alreadyPresent += 1;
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
    toImport.push(trip);
  }

  const photos: PhotoMeta[] = [];
  let photosWithoutFile = 0;
  for (const photo of parsed.photos) {
    if (knownPhotoIds.has(photo.id)) continue;
    if (!keptTripIds.has(photo.tripId)) {
      photosWithoutFile += 1;
      continue;
    }
    let blob: Blob | undefined;
    try {
      blob = await store.getPhotoBlob(photo.id, 'full');
    } catch {
      blob = undefined;
    }
    if (blob) photos.push(photo);
    else photosWithoutFile += 1;
  }
  const available = new Set([...knownPhotoIds, ...photos.map((photo) => photo.id)]);
  const fixRef = (ref: string | undefined) => {
    const id = photoIdOf(ref);
    return id && !available.has(id) ? undefined : ref;
  };
  const prepared = toImport.map((trip) => ({
    ...trip,
    cover: fixRef(trip.cover),
    lodging: trip.lodging ? { ...trip.lodging, image: fixRef(trip.lodging.image) } : undefined,
    places: trip.places.map((place) => ({ ...place, image: fixRef(place.image) })),
  }));

  let imported: { added: number; skipped: number };
  try {
    imported = await store.importTrips(prepared, photos, { overwrite: mode === 'replace' });
  } catch (error) {
    console.warn('[backup] import failed', error instanceof Error ? error.name : 'unknown');
    try {
      await store.reloadAll();
    } catch {
      /* 화면 상태만 못 맞췄어요. 저장소의 기존 기록은 그대로예요. */
    }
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
  }

  const parts: string[] = [];
  if (added > 0) parts.push(mode === 'append' ? `${added}개 여행을 새로 추가했어요. 기존 기록은 그대로예요.` : `${added}개 여행을 복원했어요.`);
  else parts.push('새로 추가한 여행이 없어요. 기존 기록은 그대로예요.');
  if (renamed > 0) parts.push(`같은 여행이 있어서 ${renamed}개는 이름 뒤에 ‘(가져옴)’을 붙여 따로 넣었어요.`);
  if (alreadyPresent > 0) parts.push(`${alreadyPresent}개는 이미 있어서 건너뛰었어요.`);
  if (failed > 0) parts.push(`${failed}개는 형식이 맞지 않아 넣지 못했어요.`);
  if (photosWithoutFile > 0) parts.push(`사진 ${photosWithoutFile}장은 파일이 없어 옮기지 않았어요.`);
  return {
    ok: true,
    mode,
    added,
    renamed,
    overwritten: mode === 'replace' ? overwritten : 0,
    alreadyPresent,
    failed,
    photosAdded: photos.length,
    photosWithoutFile,
    preferencesRestored,
    message: parts.join(' '),
  };
}
