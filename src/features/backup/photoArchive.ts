/**
 * 사진까지 담은 백업 ZIP의 모양 (UI·저장소 없음).
 *
 *   backup.json                 ← 새 형식 백업 JSON (photosIncluded: true)
 *   photos/<photoId>.jpg        ← 저장된 사진 사본 (긴 변 1600px)
 *   photos/<photoId>.thumb.jpg  ← 썸네일
 *
 * 확장자는 실제 내용(매직 바이트)에 맞춰요. 앱이 만든 사본은 모두 JPEG라서 보통 `.jpg`예요.
 * 가져올 때는 ZIP을 믿지 않아요: 이름 규칙·크기·개수·이미지 서명을 모두 확인해요.
 */
import { ZIP_MAX_BYTES, ZipError, type ZipEntry, ZipWriter, readZipDirectory, readZipEntry } from './zip';

export const ARCHIVE_LIMITS = {
  /** ZIP 파일 전체 */
  maxArchiveBytes: ZIP_MAX_BYTES,
  /** 사진 파일 한 장 (사본·썸네일 각각) */
  maxPhotoBytes: 20 * 1024 * 1024,
  /** 사진 장수 (사본 + 썸네일이라 항목은 두 배) */
  maxPhotos: 10_000,
  /** ZIP 항목 수 (backup.json, 디렉터리, 사진 사본·썸네일) */
  maxEntries: 2 * 10_000 + 64,
} as const;

export const BACKUP_JSON_NAME = 'backup.json';
const SAFE_ID = /^[A-Za-z0-9_-]{1,80}$/;
const PHOTO_FILE = /^photos\/([A-Za-z0-9_-]{1,80})(\.thumb)?\.(jpg|png|webp|gif|heic|avif)$/;

export type ImageKind = 'jpg' | 'png' | 'webp' | 'gif' | 'heic' | 'avif';

const MIME: Record<ImageKind, string> = {
  jpg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  gif: 'image/gif',
  heic: 'image/heic',
  avif: 'image/avif',
};

const ascii = (bytes: Uint8Array, start: number, end: number) => String.fromCharCode(...bytes.subarray(start, end));

/** 앞 16바이트로 이미지 종류를 알아내요. 이미지가 아니면 null. */
export function imageKindOf(head: Uint8Array): ImageKind | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpg';
  if (head.length >= 8 && ascii(head, 1, 4) === 'PNG' && head[0] === 0x89 && head[4] === 0x0d && head[5] === 0x0a && head[6] === 0x1a && head[7] === 0x0a) return 'png';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'webp';
  if (head.length >= 6 && (ascii(head, 0, 6) === 'GIF87a' || ascii(head, 0, 6) === 'GIF89a')) return 'gif';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp') {
    const brand = ascii(head, 8, 12);
    if (brand === 'avif' || brand === 'avis') return 'avif';
    if (['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1'].includes(brand)) return 'heic';
  }
  return null;
}

export function photoEntryName(id: string, variant: 'full' | 'thumb', kind: ImageKind): string | null {
  if (!SAFE_ID.test(id)) return null;
  return `photos/${id}${variant === 'thumb' ? '.thumb' : ''}.${kind}`;
}

export function isSafePhotoId(id: string): boolean {
  return SAFE_ID.test(id);
}

/** 한 틱 쉬어서 화면이 멈추지 않게 해요. */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}

// ───────────────────────── 만들기 ─────────────────────────

export type PhotoBlobGetter = (id: string, variant: 'full' | 'thumb') => Promise<Blob | undefined>;

export interface ArchiveProgress {
  /** 담은(또는 건너뛴) 사진 수 */
  done: number;
  total: number;
}

export interface BuildArchiveOptions {
  onProgress?: (progress: ArchiveProgress) => void;
  signal?: AbortSignal;
  modified?: Date;
  maxBytes?: number;
}

export interface BuiltArchive {
  blob: Blob;
  /** 사진 파일까지 담은 사진 수 */
  photoFiles: number;
  /** 이 기기에 파일이 없어 정보만 담은 사진 id */
  missing: string[];
}

export class ArchiveAbortedError extends Error {
  constructor() {
    super('aborted');
    this.name = 'AbortError';
  }
}

async function kindOfBlob(blob: Blob): Promise<ImageKind | null> {
  return imageKindOf(new Uint8Array(await blob.slice(0, 16).arrayBuffer()));
}

/**
 * backup.json + 사진 파일 → ZIP Blob. 사진은 한 장씩 읽고(CRC 계산) 사이사이 화면에 양보해요.
 * 2GB를 넘으면 ZipError('too-large')를 던져요. `signal`로 멈추면 ArchiveAbortedError.
 */
export async function buildPhotoArchive(json: string, photoIds: string[], getBlob: PhotoBlobGetter, options: BuildArchiveOptions = {}): Promise<BuiltArchive> {
  const zip = new ZipWriter({ modified: options.modified, maxBytes: options.maxBytes });
  await zip.add(BACKUP_JSON_NAME, new TextEncoder().encode(json));
  const missing: string[] = [];
  let photoFiles = 0;
  const total = photoIds.length;
  options.onProgress?.({ done: 0, total });
  for (let index = 0; index < total; index += 1) {
    if (options.signal?.aborted) throw new ArchiveAbortedError();
    const id = photoIds[index] as string;
    let full: Blob | undefined;
    let thumb: Blob | undefined;
    try {
      [full, thumb] = await Promise.all([getBlob(id, 'full'), getBlob(id, 'thumb')]);
    } catch {
      full = undefined;
    }
    const fullKind = full && full.size > 0 ? await kindOfBlob(full) : null;
    const fullName = fullKind ? photoEntryName(id, 'full', fullKind) : null;
    if (full && fullName && full.size <= ARCHIVE_LIMITS.maxPhotoBytes) {
      await zip.add(fullName, full);
      photoFiles += 1;
      const thumbKind = thumb && thumb.size > 0 && thumb.size <= ARCHIVE_LIMITS.maxPhotoBytes ? await kindOfBlob(thumb) : null;
      const thumbName = thumbKind ? photoEntryName(id, 'thumb', thumbKind) : null;
      if (thumb && thumbName) await zip.add(thumbName, thumb);
    } else {
      missing.push(id);
    }
    options.onProgress?.({ done: index + 1, total });
    await yieldToUi();
  }
  if (options.signal?.aborted) throw new ArchiveAbortedError();
  return { blob: zip.finish(), photoFiles, missing };
}

/** 사진 파일 크기 합(사본 + 썸네일). 만들기 전에 보여 줄 예상 크기예요. */
export async function sumPhotoBytes(photoIds: string[], getBlob: PhotoBlobGetter, signal?: AbortSignal): Promise<{ bytes: number; withFile: number }> {
  let bytes = 0;
  let withFile = 0;
  for (let index = 0; index < photoIds.length; index += 1) {
    if (signal?.aborted) break;
    const id = photoIds[index] as string;
    try {
      const [full, thumb] = await Promise.all([getBlob(id, 'full'), getBlob(id, 'thumb')]);
      if (full && full.size > 0) {
        withFile += 1;
        bytes += full.size + (thumb?.size ?? 0) + 2 * (30 + 46 + 2 * (id.length + 20));
      }
    } catch {
      /* 파일 없음으로 셈해요 */
    }
    if (index % 50 === 49) await yieldToUi();
  }
  return { bytes, withFile };
}

// ───────────────────────── 열기 ─────────────────────────

export interface ArchivePhotoFiles {
  full: ZipEntry;
  thumb?: ZipEntry;
}

export interface OpenedArchive {
  /** 파일 전체 (항목은 필요할 때 이 안에서 읽어요) */
  file: Blob;
  json: string;
  /** 사진 id → ZIP 항목 */
  photos: Map<string, ArchivePhotoFiles>;
  /** 규칙에 맞지 않아 건너뛴 항목 수 (모르는 파일, 썸네일만 있는 사진 등) */
  ignoredEntries: number;
  /** 너무 커서 건너뛴 사진 파일 수 */
  oversizedPhotos: number;
}

export type ArchiveErrorKind = 'not-backup' | 'invalid-zip' | 'unsafe-zip' | 'too-large' | 'json-too-large';

export class ArchiveError extends Error {
  readonly kind: ArchiveErrorKind;
  constructor(kind: ArchiveErrorKind, message: string) {
    super(message);
    this.name = 'ArchiveError';
    this.kind = kind;
  }
}

function archiveErrorOf(error: unknown): ArchiveError {
  if (error instanceof ArchiveError) return error;
  if (error instanceof ZipError) {
    if (error.code === 'unsafe-name' || error.code === 'duplicate-name') return new ArchiveError('unsafe-zip', error.message);
    if (error.code === 'too-large' || error.code === 'too-many-entries') return new ArchiveError('too-large', error.message);
    return new ArchiveError('invalid-zip', error.message);
  }
  return new ArchiveError('invalid-zip', 'read failed');
}

/**
 * 백업 ZIP을 열어 backup.json 글자와 사진 항목 목록을 돌려줘요. 사진 내용은 아직 읽지 않아요.
 * backup.json은 맨 위 또는 한 단계 폴더 안(다른 도구로 폴더째 다시 묶은 경우)에 있어야 해요.
 */
export async function openPhotoArchive(file: Blob, maxJsonBytes: number): Promise<OpenedArchive> {
  if (file.size > ARCHIVE_LIMITS.maxArchiveBytes) throw new ArchiveError('too-large', 'zip too large');
  let entries: ZipEntry[];
  try {
    entries = await readZipDirectory(file, {
      maxArchiveBytes: ARCHIVE_LIMITS.maxArchiveBytes,
      maxEntries: ARCHIVE_LIMITS.maxEntries,
      // 항목별 한도(사진 20MB, JSON 8MB)는 아래에서 읽기 전에 따로 봐요. 큰 사진 하나 때문에 전체를 거절하지 않게요.
      maxEntryBytes: ARCHIVE_LIMITS.maxArchiveBytes,
      maxTotalBytes: ARCHIVE_LIMITS.maxArchiveBytes,
    });
  } catch (error) {
    throw archiveErrorOf(error);
  }
  const roots = entries.filter((entry) => entry.name === BACKUP_JSON_NAME);
  const nested = entries.filter((entry) => /^[^/]+\/backup\.json$/.test(entry.name) && !entry.name.startsWith('__MACOSX/'));
  let prefix = '';
  let jsonEntry: ZipEntry | undefined = roots[0];
  if (!jsonEntry) {
    if (nested.length !== 1) throw new ArchiveError('not-backup', 'no backup.json');
    jsonEntry = nested[0] as ZipEntry;
    prefix = jsonEntry.name.slice(0, -BACKUP_JSON_NAME.length);
  }
  if (jsonEntry.size > maxJsonBytes) throw new ArchiveError('json-too-large', 'backup.json too large');
  let json: string;
  try {
    json = new TextDecoder('utf-8').decode(await readZipEntry(file, jsonEntry));
  } catch (error) {
    throw archiveErrorOf(error);
  }

  const photos = new Map<string, { full?: ZipEntry; thumb?: ZipEntry }>();
  const poisoned = new Set<string>();
  let ignoredEntries = 0;
  let oversizedPhotos = 0;
  for (const entry of entries) {
    if (entry === jsonEntry || entry.isDirectory) continue;
    const match = entry.name.startsWith(prefix) ? PHOTO_FILE.exec(entry.name.slice(prefix.length)) : null;
    if (!match) {
      ignoredEntries += 1;
      continue;
    }
    if (entry.size > ARCHIVE_LIMITS.maxPhotoBytes) {
      oversizedPhotos += 1;
      continue;
    }
    const id = match[1] as string;
    const slot = photos.get(id) ?? {};
    const variant = match[2] ? 'thumb' : 'full';
    // 같은 사진에 확장자만 다른 파일이 두 개 이상이면 어느 쪽이 맞는지 몰라서 그 사진은 통째로 버려요.
    if (poisoned.has(id) || slot[variant]) {
      poisoned.add(id);
      ignoredEntries += 1;
      continue;
    }
    slot[variant] = entry;
    photos.set(id, slot);
    if (photos.size > ARCHIVE_LIMITS.maxPhotos) throw new ArchiveError('too-large', 'too many photos');
  }
  const complete = new Map<string, ArchivePhotoFiles>();
  for (const [id, slot] of photos) {
    if (poisoned.has(id)) {
      ignoredEntries += (slot.full ? 1 : 0) + (slot.thumb ? 1 : 0);
      continue;
    }
    if (slot.full) complete.set(id, slot.thumb ? { full: slot.full, thumb: slot.thumb } : { full: slot.full });
    else if (slot.thumb) ignoredEntries += 1;
  }
  return { file, json, photos: complete, ignoredEntries, oversizedPhotos };
}

export type PhotoReadFailure = 'damaged' | 'not-image';

/**
 * ZIP 안의 사진 하나를 읽어 Blob으로 돌려줘요. CRC와 이미지 서명을 확인해요.
 * 썸네일이 없거나 깨졌으면 사본을 썸네일로도 써요.
 */
export async function readArchivePhoto(archive: Blob, files: ArchivePhotoFiles): Promise<{ ok: true; full: Blob; thumb: Blob } | { ok: false; reason: PhotoReadFailure }> {
  let fullBytes: Uint8Array<ArrayBuffer>;
  try {
    fullBytes = await readZipEntry(archive, files.full);
  } catch {
    return { ok: false, reason: 'damaged' };
  }
  const fullKind = imageKindOf(fullBytes.subarray(0, 16));
  if (!fullKind) return { ok: false, reason: 'not-image' };
  const full = new Blob([fullBytes], { type: MIME[fullKind] });
  let thumb = full;
  if (files.thumb) {
    try {
      const thumbBytes = await readZipEntry(archive, files.thumb);
      const thumbKind = imageKindOf(thumbBytes.subarray(0, 16));
      if (thumbKind) thumb = new Blob([thumbBytes], { type: MIME[thumbKind] });
    } catch {
      thumb = full;
    }
  }
  return { ok: true, full, thumb };
}
