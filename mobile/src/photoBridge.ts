/**
 * WebView↔앱 사진 연결 v1 (앱 쪽 규칙). React Native에 기대지 않는 순수 함수라
 * `npm test`(node --experimental-strip-types --test)로 표 테스트를 돌려요(tests/photoBridge.test.ts).
 * 이 파일은 다른 앱 파일을 불러오지 않아요(node가 확장자 없는 경로를 찾지 못해서예요).
 *
 * 왜 있나: iOS WKWebView의 <input type=file> 사진 고르기는 고른 사진의 촬영 위치(GPS)를 빼고 줘요.
 * 그래서 iOS 앱은 시스템 사진 선택기(PHPicker, expo-image-picker)로 고르고, 사진 파일 바이트를 웹에 나눠 보내요.
 * 웹은 받은 바이트를 그대로 File로 만들어 기존 사진 흐름(readPhotoFacts 등)에 넣어요.
 *
 * 웹 쪽 계약은 ../src/platform/native/photos.ts 예요. 이름·모양은 추가만 해요(docs/PLATFORMS.md §3).
 * - 기능 이름(capabilities): 'photos.pick_v1', 'photos.read_v1', 'photos.release_v1' (iOS만 알려요. 안드로이드는 웹 파일 고르기로도 GPS가 남아요)
 * - 웹→앱: { type: 'photos.pick_v1', id, max }           max: 1~500장
 * - 앱→웹: { type: 'photos.result_v1', id, ok: true, photos: [{ ref, name, mime, size, location? }] }
 *          { type: 'photos.result_v1', id, ok: false, reason: 'cancel' | 'error' | 'busy' | 'invalid' }
 * - 웹→앱: { type: 'photos.read_v1', id, ref, offset, length }   length: 1~CHUNK_MAX_BYTES
 * - 앱→웹: { type: 'photos.chunk_v1', id, ok: true, offset, data(base64), eof }
 *          { type: 'photos.chunk_v1', id, ok: false, reason: 'error' | 'invalid' }
 * - 웹→앱: { type: 'photos.release_v1', id, refs: string[] }   refs: 1~500개. 웹이 저장까지 끝낸 사진이에요. 답하지 않아요.
 *          앱은 그 ref의 사본 파일을 지워요. 사본은 새로 고르기 전(웹이 읽는 중이 아닐 때)과 앱 시작 때도 지워요.
 * ref는 앱이 정한 무작위 이름이에요. 웹은 파일 경로를 보내지 않고, 앱은 자기가 준 ref의 파일만 읽어요.
 * location은 사진 보관함 권한이 있을 때 PHAsset의 위치예요(파일 EXIF에 위치가 없을 때 웹이 채워요).
 */

export const PHOTOS_PICK = 'photos.pick_v1';
export const PHOTOS_READ = 'photos.read_v1';
export const PHOTOS_RESULT = 'photos.result_v1';
export const PHOTOS_CHUNK = 'photos.chunk_v1';
export const PHOTOS_RELEASE = 'photos.release_v1';

/** 이 앱이 웹에 알리는 사진 기능. iOS만이에요. */
export function photoCapabilitiesFor(platform: 'ios' | 'android'): string[] {
  return platform === 'ios' ? [PHOTOS_PICK, PHOTOS_READ, PHOTOS_RELEASE] : [];
}

/**
 * expo-image-picker(iOS)가 고른 사진의 사본을 두는 폴더: <앱 Caches>/ImagePicker
 * (node_modules/expo-image-picker/ios/MediaHandler.swift의 generateUrl). 앱 시작 때 통째로 비워요(그때는 기억하는 ref가 없어요).
 */
export const PICKER_CACHE_DIR = 'ImagePicker';
/** 마지막 조각 읽기 뒤 이만큼 조용하면 웹이 읽는 중이 아니라고 봐요(웹은 조각을 잇달아 요청해요, 한 조각 시간 제한 30초) */
export const READ_QUIET_MS = 60 * 1000;

/** 한 번에 고를 수 있는 최대 장수 (웹 photoPlatform.maxBatch와 같아요) */
export const PICK_MAX = 500;
/** 한 번에 보내는 바이트 (base64로 약 700KB). 웹 CHUNK_BYTES와 같거나 커야 해요. */
export const CHUNK_MAX_BYTES = 512 * 1024;
/** 웹 photoFormat.ts의 MAX_PHOTO_BYTES(20MB)보다 조금 넉넉하게: 이보다 큰 파일은 읽어 주지 않아요 */
export const FILE_MAX_BYTES = 64 * 1024 * 1024;
/** 기억하는 ref 수. 넘으면 오래된 것부터 지우고 그 파일도 지워요. */
export const REF_MEMORY = 1000;

/** 웹 bridge.ts의 MAX_MESSAGE_CHARS와 같아요 */
const MAX_MESSAGE_CHARS = 64 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
export const REF_RE = /^p[0-9a-f]{32}$/;
const NAME_MAX = 120;
const MIME_RE = /^image\/[a-z0-9.+-]{1,40}$/;

export type PhotoMessage =
  | { type: typeof PHOTOS_PICK; id: string; max: number }
  | { type: typeof PHOTOS_READ; id: string; ref: string; offset: number; length: number }
  | { type: typeof PHOTOS_RELEASE; id: string; refs: string[] }
  /** 아는 이름이지만 값이 틀렸어요 → invalid로 답해요 */
  | { type: 'invalid'; replyType: typeof PHOTOS_RESULT | typeof PHOTOS_CHUNK; id: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function isCount(value: unknown, min: number, max: number): value is number {
  return typeof value === 'number' && Number.isInteger(value) && value >= min && value <= max;
}

/**
 * 웹이 보낸 문자열을 읽어요. 모르는 이름·id 없음·읽을 수 없음은 null(답하지 않고 무시해요. 로그인 메시지도 여기서는 null).
 * 사진 기능은 iOS만이라 안드로이드에 오면 invalid로 답해요.
 */
export function parsePhotoMessage(raw: unknown, platform: 'ios' | 'android'): PhotoMessage | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_CHARS) return null;
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(message)) return null;
  const { type, id } = message;
  if (typeof type !== 'string' || typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (type === PHOTOS_PICK) {
    if (platform !== 'ios' || !isCount(message.max, 1, PICK_MAX)) return { type: 'invalid', replyType: PHOTOS_RESULT, id };
    return { type: PHOTOS_PICK, id, max: message.max };
  }
  if (type === PHOTOS_READ) {
    const { ref, offset, length } = message;
    if (platform !== 'ios' || typeof ref !== 'string' || !REF_RE.test(ref) || !isCount(offset, 0, FILE_MAX_BYTES) || !isCount(length, 1, CHUNK_MAX_BYTES)) {
      return { type: 'invalid', replyType: PHOTOS_CHUNK, id };
    }
    return { type: PHOTOS_READ, id, ref, offset, length };
  }
  if (type === PHOTOS_RELEASE) {
    // 답을 기다리지 않는 알림이라 틀리면 무시해요(지울 파일은 다음 고르기·앱 시작 때 지워요)
    const { refs } = message;
    if (platform !== 'ios' || !Array.isArray(refs) || refs.length < 1 || refs.length > PICK_MAX) return null;
    const unique = new Set<string>();
    for (const ref of refs as unknown[]) {
      if (typeof ref !== 'string' || !REF_RE.test(ref)) return null;
      unique.add(ref);
    }
    return { type: PHOTOS_RELEASE, id, refs: [...unique] };
  }
  return null;
}

/** 16바이트 무작위 값 → ref ('p' + 16진수 32자리) */
export function makeRef(bytes: Uint8Array): string {
  if (bytes.length !== 16) throw new Error('ref needs 16 bytes');
  return `p${Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('')}`;
}

/**
 * 이미 쓰는 ref와 겹치지 않는 새 ref. ref는 비밀 값이 아니라서(앱 host 화면의 메시지만 받고 자기가 준 ref만 읽어요)
 * 겹치지만 않으면 돼요. 무작위 원천이 약해도(Hermes에 crypto.getRandomValues가 없을 수 있어요) 겹침은 여기서 막아요.
 */
export function uniqueRef(nextBytes: () => Uint8Array, taken: (ref: string) => boolean, tries = 8): string {
  for (let attempt = 0; attempt < tries; attempt += 1) {
    const ref = makeRef(nextBytes());
    if (!taken(ref)) return ref;
  }
  throw new Error('no unique ref');
}

/** 새로 고르기 전에 이전 고르기의 사본을 지워도 되는지: 읽은 적이 없거나 마지막 읽기 뒤 READ_QUIET_MS가 지났을 때 */
export function canDropPreviousPicks(lastReadAt: number | null, now: number, quietMs: number = READ_QUIET_MS): boolean {
  if (lastReadAt === null || now < lastReadAt) return true;
  return now - lastReadAt >= quietMs;
}

export type PhotoLocation = { lat: number; lng: number };

export type PickedPhoto = { ref: string; name: string; mime: string; size: number; location?: PhotoLocation };

export type PhotoReply =
  | { type: typeof PHOTOS_RESULT; id: string; ok: true; photos: PickedPhoto[] }
  | { type: typeof PHOTOS_CHUNK; id: string; ok: true; offset: number; data: string; eof: boolean }
  | { type: typeof PHOTOS_RESULT | typeof PHOTOS_CHUNK; id: string; ok: false; reason: 'cancel' | 'error' | 'busy' | 'invalid' };

export function photoFailReply(type: typeof PHOTOS_RESULT | typeof PHOTOS_CHUNK, id: string, reason: 'cancel' | 'error' | 'busy' | 'invalid'): PhotoReply {
  return { type, id, ok: false, reason };
}

const MIME_BY_EXT: Record<string, string> = {
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  png: 'image/png',
  webp: 'image/webp',
  heic: 'image/heic',
  heif: 'image/heif',
  gif: 'image/gif',
};

function extensionOf(name: string): string {
  const at = name.lastIndexOf('.');
  return at > 0 ? name.slice(at + 1).toLowerCase() : '';
}

/**
 * 웹에 알릴 파일 이름. 경로·제어 문자·방향 문자를 빼고 120자로 줄여요(확장자는 지켜요).
 * 이름이 없으면 uri의 마지막 조각, 그것도 없으면 photo-<순서>.jpg.
 */
export function cleanPhotoName(fileName: unknown, uri: unknown, index: number): string {
  const fromUri = typeof uri === 'string' ? uri.split(/[/\\]/).pop() ?? '' : '';
  let decoded = fromUri;
  try {
    decoded = decodeURIComponent(fromUri);
  } catch {
    /* 그대로 써요 */
  }
  const candidates = [typeof fileName === 'string' ? fileName : '', decoded];
  for (const candidate of candidates) {
    // eslint-disable-next-line no-control-regex
    const text = candidate.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069/\\:]/g, '').trim();
    if (!text || text === '.' || text === '..') continue;
    if (text.length <= NAME_MAX) return text;
    const ext = extensionOf(text);
    const keep = ext && ext.length < 10 ? `.${ext}` : '';
    return text.slice(0, NAME_MAX - keep.length) + keep;
  }
  return `photo-${index + 1}.jpg`;
}

/** 파일 형식 이름. 선택기가 준 값이 image/* 모양이면 그대로, 아니면 확장자로 정해요. */
export function photoMime(mimeType: unknown, name: string): string {
  if (typeof mimeType === 'string' && MIME_RE.test(mimeType.toLowerCase())) return mimeType.toLowerCase();
  return MIME_BY_EXT[extensionOf(name)] ?? 'image/jpeg';
}

/** 위도·경도가 둘 다 쓸 수 있는 값일 때만(0,0은 위치 없음으로 봐요). 웹 readPhotoFacts처럼 소수 6자리로. */
export function cleanLocation(value: unknown): PhotoLocation | undefined {
  if (!isPlainObject(value)) return undefined;
  const { latitude, longitude } = value;
  if (typeof latitude !== 'number' || typeof longitude !== 'number') return undefined;
  if (!Number.isFinite(latitude) || !Number.isFinite(longitude)) return undefined;
  if (Math.abs(latitude) > 90 || Math.abs(longitude) > 180) return undefined;
  if (latitude === 0 && longitude === 0) return undefined;
  return { lat: Math.round(latitude * 1e6) / 1e6, lng: Math.round(longitude * 1e6) / 1e6 };
}

const BASE64 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';

/** 바이트 → base64 (Hermes의 btoa에 기대지 않아요) */
export function toBase64(bytes: Uint8Array): string {
  const parts: string[] = [];
  let line = '';
  const length = bytes.length;
  let index = 0;
  for (; index + 2 < length; index += 3) {
    const n = (bytes[index] << 16) | (bytes[index + 1] << 8) | bytes[index + 2];
    line += BASE64[(n >> 18) & 63] + BASE64[(n >> 12) & 63] + BASE64[(n >> 6) & 63] + BASE64[n & 63];
    if (line.length >= 8192) {
      parts.push(line);
      line = '';
    }
  }
  const rest = length - index;
  if (rest === 1) {
    const n = bytes[index] << 16;
    line += `${BASE64[(n >> 18) & 63]}${BASE64[(n >> 12) & 63]}==`;
  } else if (rest === 2) {
    const n = (bytes[index] << 16) | (bytes[index + 1] << 8);
    line += `${BASE64[(n >> 18) & 63]}${BASE64[(n >> 12) & 63]}${BASE64[(n >> 6) & 63]}=`;
  }
  parts.push(line);
  return parts.join('');
}

/** 고른 사진 ref → 파일 위치. 오래된 것부터 잊고, 잊은 파일 uri를 돌려줘요(지우라고). */
export class RefTable {
  private readonly entries = new Map<string, { uri: string; size: number }>();
  private readonly limit: number;

  /** node --experimental-strip-types는 생성자 매개변수 속성을 못 읽어서 필드를 따로 적어요 */
  constructor(limit: number = REF_MEMORY) {
    this.limit = limit;
  }

  add(ref: string, uri: string, size: number): string[] {
    this.entries.set(ref, { uri, size });
    const dropped: string[] = [];
    while (this.entries.size > this.limit) {
      const oldest = this.entries.keys().next().value as string;
      const entry = this.entries.get(oldest);
      this.entries.delete(oldest);
      if (entry) dropped.push(entry.uri);
    }
    return dropped;
  }

  get(ref: string): { uri: string; size: number } | undefined {
    return this.entries.get(ref);
  }

  /** 웹이 다 쓴 ref를 잊고 그 파일 uri를 돌려줘요(지우라고). 모르는 ref는 건너뛰어요. */
  release(refs: readonly string[]): string[] {
    const dropped: string[] = [];
    for (const ref of refs) {
      const entry = this.entries.get(ref);
      if (!entry) continue;
      this.entries.delete(ref);
      dropped.push(entry.uri);
    }
    return dropped;
  }

  /** 모두 잊고 모든 파일 uri를 돌려줘요(새로 고르기 전) */
  clear(): string[] {
    const dropped = Array.from(this.entries.values(), (entry) => entry.uri);
    this.entries.clear();
    return dropped;
  }

  get size(): number {
    return this.entries.size;
  }
}

/** 읽을 범위를 파일 크기 안으로 맞춰요. offset이 끝을 넘으면 null. */
export function readWindow(offset: number, length: number, size: number): { offset: number; length: number } | null {
  if (offset > size) return null;
  return { offset, length: Math.max(0, Math.min(length, size - offset)) };
}
