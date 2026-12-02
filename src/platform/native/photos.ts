/**
 * 앱 안 사진 고르기 (웹 쪽). iOS 앱만 이 기능을 알려요. 브라우저·안드로이드 앱·옛 앱은 지금처럼 <input type=file>을 써요.
 *
 * 왜: iOS WKWebView의 파일 고르기는 사진의 촬영 위치(GPS)를 빼고 줘요. 앱이 시스템 사진 선택기(PHPicker)로 고른
 * 파일 바이트를 받아 같은 File로 만들면, 사진 흐름(readPhotoFacts → 흐름 채우기)이 그대로 위치를 읽어요.
 *
 * 연결 메시지 v1 (docs/PLATFORMS.md §3, 추가만. 앱 쪽 규칙은 mobile/src/photoBridge.ts):
 * - 기능 이름: 'photos.pick_v1'과 'photos.read_v1'이 둘 다 있을 때만 써요.
 * - 웹→앱 'photos.pick_v1' { id, max }
 *   앱→웹 'photos.result_v1' { id, ok: true, photos: [{ ref, name, mime, size, location?: { lat, lng } }] }
 *                            { id, ok: false, reason: 'cancel' | 'error' | 'busy' | 'invalid' }
 *   location은 사진 보관함 권한이 있을 때 앱이 PHAsset에서 읽은 위치예요. 파일 EXIF에 위치가 없을 때만 써요.
 * - 웹→앱 'photos.read_v1' { id, ref, offset, length }  (length ≤ 512KB)
 *   앱→웹 'photos.chunk_v1' { id, ok: true, offset, data: base64, eof } | { id, ok: false, reason }
 *   한 번에 한 조각만 요청해요(차례 줄). 바이트는 원본 그대로라 지문(SHA-256)·EXIF가 앱 밖과 같아요.
 * - 웹→앱 'photos.release_v1' { id, refs: string[] }  (1~500개, 답 없음) 'photos.release_v1' 기능이 있을 때만.
 *   흐름 저장·일기 가져오기·카메라 확인이 끝나면 보내요. 앱은 그 사본 파일을 지워요.
 * 사진 내용·위치는 콘솔에 남기지 않아요.
 */
import type { PhotoFacts } from '@/domain/photoMatch';
import { type BridgeFailureReason, hasCapability, postBridgeNotice, sendBridgeRequest } from './bridge';

export const PHOTOS_PICK = 'photos.pick_v1';
export const PHOTOS_READ = 'photos.read_v1';
export const PHOTOS_RESULT = 'photos.result_v1';
export const PHOTOS_CHUNK = 'photos.chunk_v1';
export const PHOTOS_RELEASE = 'photos.release_v1';

/** 한 번에 받는 조각 (앱 CHUNK_MAX_BYTES와 같아요) */
export const CHUNK_BYTES = 512 * 1024;
/** 앱이 읽어 주는 파일 크기 한도 (앱 FILE_MAX_BYTES와 같아요). 사진 한도(20MB)는 photoFormat이 따로 봐요. */
const FILE_MAX_BYTES = 64 * 1024 * 1024;
const PICK_MAX = 500;
/** 사진을 고르는 동안 + 앱이 고른 사진을 복사하는 동안 기다려요. 앱이 닫힘·취소를 알려 주니 넉넉히 둬요. */
const PICK_TIMEOUT_MS = 30 * 60 * 1000;
const READ_TIMEOUT_MS = 30 * 1000;

const REF_RE = /^p[0-9a-f]{32}$/;
const MIME_RE = /^image\/[a-z0-9.+-]{1,40}$/;
const BASE64_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const NAME_MAX = 120;

export interface NativePhotoLocation {
  lat: number;
  lng: number;
}

export interface NativePickedPhoto {
  /** 앱이 정한 파일 이름표 (read_v1에 그대로 보내요) */
  ref: string;
  name: string;
  mime: string;
  /** 바이트 수 */
  size: number;
  location?: NativePhotoLocation;
}

/** 앱 사진 기능이 있는지. 두 이름이 다 있어야 해요(옛 앱·안드로이드·브라우저는 false). */
export function nativePhotosAvailable(): boolean {
  return hasCapability(PHOTOS_PICK) && hasCapability(PHOTOS_READ);
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function cleanName(value: unknown): string | null {
  if (typeof value !== 'string') return null;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069/\\]/g, '').trim().slice(0, NAME_MAX);
  return text || null;
}

function cleanLocation(value: unknown): NativePhotoLocation | undefined {
  if (!isPlainObject(value)) return undefined;
  const { lat, lng } = value;
  if (typeof lat !== 'number' || typeof lng !== 'number' || !Number.isFinite(lat) || !Number.isFinite(lng)) return undefined;
  if (Math.abs(lat) > 90 || Math.abs(lng) > 180 || (lat === 0 && lng === 0)) return undefined;
  return { lat: Math.round(lat * 1e6) / 1e6, lng: Math.round(lng * 1e6) / 1e6 };
}

/** photos.result_v1 { ok: true }의 사진 목록. 한 장이라도 모양이 틀리면 전체를 null(→ error)로 봐요. */
export function parsePickedPhotos(message: Record<string, unknown>): NativePickedPhoto[] | null {
  const { photos } = message;
  if (!Array.isArray(photos) || photos.length > PICK_MAX) return null;
  const result: NativePickedPhoto[] = [];
  const seen = new Set<string>();
  for (const raw of photos as unknown[]) {
    if (!isPlainObject(raw)) return null;
    const { ref, mime, size } = raw;
    const name = cleanName(raw.name);
    if (typeof ref !== 'string' || !REF_RE.test(ref) || seen.has(ref)) return null;
    if (!name || typeof mime !== 'string' || !MIME_RE.test(mime)) return null;
    if (typeof size !== 'number' || !Number.isInteger(size) || size < 0 || size > FILE_MAX_BYTES) return null;
    seen.add(ref);
    const photo: NativePickedPhoto = { ref, name, mime, size };
    const location = cleanLocation(raw.location);
    if (location) photo.location = location;
    result.push(photo);
  }
  return result;
}

export type NativePickResult = { ok: true; photos: NativePickedPhoto[] } | { ok: false; reason: BridgeFailureReason };

/** 앱의 사진 선택기를 열어요. 취소는 { ok: false, reason: 'cancel' }. */
export async function pickNativePhotos(max: number): Promise<NativePickResult> {
  const limit = Math.max(1, Math.min(PICK_MAX, Math.floor(max)));
  const result = await sendBridgeRequest({
    type: PHOTOS_PICK,
    payload: { max: limit },
    responseType: PHOTOS_RESULT,
    parse: parsePickedPhotos,
    timeoutMs: PICK_TIMEOUT_MS,
  });
  return result.ok ? { ok: true, photos: result.value.slice(0, limit) } : result;
}

interface Chunk {
  offset: number;
  bytes: Uint8Array<ArrayBuffer>;
  eof: boolean;
}

function decodeBase64(data: string): Uint8Array<ArrayBuffer> | null {
  if (data.length % 4 !== 0 || data.length > Math.ceil(CHUNK_BYTES / 3) * 4 || !BASE64_RE.test(data)) return null;
  try {
    const binary = atob(data);
    const bytes = new Uint8Array(binary.length);
    for (let index = 0; index < binary.length; index += 1) bytes[index] = binary.charCodeAt(index);
    return bytes;
  } catch {
    return null;
  }
}

/** photos.chunk_v1 { ok: true } 조각. 모양이 틀리면 null(→ error). */
export function parseChunk(message: Record<string, unknown>): Chunk | null {
  const { offset, data, eof } = message;
  if (typeof offset !== 'number' || !Number.isInteger(offset) || offset < 0 || offset > FILE_MAX_BYTES) return null;
  if (typeof data !== 'string' || typeof eof !== 'boolean') return null;
  const bytes = decodeBase64(data);
  return bytes ? { offset, bytes, eof } : null;
}

/** 조각 요청을 한 줄로 세워요(연결은 같은 이름의 요청을 한 번에 하나만 보내요) */
let readQueue: Promise<unknown> = Promise.resolve();

function inQueue<T>(task: () => Promise<T>): Promise<T> {
  const run = readQueue.then(task, task);
  readQueue = run.catch(() => undefined);
  return run;
}

export type NativeReadResult = { ok: true; file: File } | { ok: false; reason: BridgeFailureReason };

async function readAll(photo: NativePickedPhoto): Promise<NativeReadResult> {
  const parts: Uint8Array<ArrayBuffer>[] = [];
  let offset = 0;
  for (;;) {
    const result = await sendBridgeRequest({
      type: PHOTOS_READ,
      payload: { ref: photo.ref, offset, length: CHUNK_BYTES },
      responseType: PHOTOS_CHUNK,
      parse: parseChunk,
      timeoutMs: READ_TIMEOUT_MS,
    });
    if (!result.ok) return result;
    const chunk = result.value;
    // 다른 자리의 조각, 알린 크기를 넘는 파일, 끝이 아닌데 빈 조각이면 멈춰요(끝없이 돌지 않게)
    if (chunk.offset !== offset) return { ok: false, reason: 'error' };
    offset += chunk.bytes.length;
    if (offset > photo.size || offset > FILE_MAX_BYTES) return { ok: false, reason: 'error' };
    if (chunk.bytes.length > 0) parts.push(chunk.bytes);
    if (chunk.eof) break;
    if (chunk.bytes.length === 0) return { ok: false, reason: 'error' };
  }
  if (offset !== photo.size) return { ok: false, reason: 'error' };
  return { ok: true, file: new File(parts, photo.name, { type: photo.mime, lastModified: 0 }) };
}

/** 고른 사진의 원본 바이트를 앱에서 받아 File로 만들어요. 예외를 던지지 않아요. */
export function readNativePhoto(photo: NativePickedPhoto): Promise<NativeReadResult> {
  return inQueue(() => readAll(photo));
}

/** 파일 EXIF에 위치가 없을 때만 앱이 알려 준 위치(PHAsset)로 채워요. 시각은 건드리지 않아요. */
export function withNativeLocation(facts: PhotoFacts, location: NativePhotoLocation | undefined): PhotoFacts {
  if (!location || (facts.lat !== undefined && facts.lng !== undefined)) return facts;
  return { ...facts, lat: location.lat, lng: location.lng };
}

/** 다 쓴 사진의 ref를 앱에 알려 사본을 지우게 해요. 기능이 없으면(옛 앱) 아무것도 하지 않아요. 한 번에 500개씩. */
export function releaseNativePhotos(refs: readonly string[]): void {
  const unique = [...new Set(refs.filter((ref) => REF_RE.test(ref)))];
  if (unique.length === 0 || !hasCapability(PHOTOS_RELEASE)) return;
  for (let start = 0; start < unique.length; start += PICK_MAX) {
    postBridgeNotice(PHOTOS_RELEASE, { refs: unique.slice(start, start + PICK_MAX) });
  }
}
