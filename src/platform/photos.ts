/**
 * 사진 가져오기 어댑터.
 *
 * 화면은 `PhotoPlatform` 인터페이스만 알아요. 웹 구현(파일 선택·끌어놓기)이 기본이고,
 * iOS 앱이 사진 연결(`photos.pick_v1`, ./native/photos.ts)을 알리면 고르기만 시스템 사진 선택기로 바꿔요.
 * 그때 고른 사진은 빈 자리표 File로 돌려주고, 분석·저장 사본을 만들 때 앱에서 원본 바이트를 받아 와요
 * (여러 장을 한꺼번에 메모리에 들고 있지 않게). 화면 코드는 갈래 없이 같은 함수를 불러요.
 *
 * 사진은 전부 기기 안에서 분석해요. 여기서는 어떤 바이트도 서버로 보내지 않아요(계정 저장은 src/data/supabase/photoSync.ts).
 */
import type { PhotoFacts } from '@/domain/photoMatch';
import { readPhotoFacts } from './exif';
import { type PhotoFormat, type PhotoProblem, MAX_PHOTO_BYTES, checkPhotoFile } from './photoFormat';
import { type Rendition, renderPhoto, renderThumb } from './imageResize';
import { type NativePickedPhoto, nativePhotosAvailable, pickNativePhotos, readNativePhoto, releaseNativePhotos, withNativeLocation } from './native/photos';

export type { PhotoFormat, PhotoProblem } from './photoFormat';

export interface AnalysedPhoto {
  file: File;
  fileName: string;
  /** 원본 파일 크기(바이트) */
  size: number;
  format: PhotoFormat;
  /** 원본 바이트의 SHA-256 (중복 확인용) */
  hash: string;
  facts: PhotoFacts;
  /** 미리보기용 작은 사본 */
  preview: Blob;
  width: number;
  height: number;
}

export interface PhotoFailure {
  fileName: string;
  problem: PhotoProblem;
  message: string;
}

export type AnalyseResult = { ok: true; photo: AnalysedPhoto } | { ok: false; failure: PhotoFailure };

export interface AnalyseOptions {
  /** 파일 자체의 EXIF만 봐요(앱이 알려 준 사진 보관함 위치로 채우지 않아요). 카메라 확인 같은 진단용. */
  fileExifOnly?: boolean;
}

export interface PhotoPlatform {
  readonly kind: 'web' | 'native';
  /** 한 번에 고를 수 있는 최대 장수 */
  readonly maxBatch: number;
  /** 사진을 골라요. 취소하면 빈 배열 */
  pick(): Promise<File[]>;
  /** 형식 검사 → 지문 → EXIF → 미리보기 */
  analyse(file: File, options?: AnalyseOptions): Promise<AnalyseResult>;
  /** 저장용 사본 (긴 변 1600px JPEG + 썸네일) */
  render(file: Blob): Promise<Rendition>;
  /** 저장·확인까지 끝난 사진을 놓아줘요(앱이 고른 사본을 지워요). 웹에서 고른 파일은 아무 일도 없어요. 예외를 던지지 않아요. */
  release(files: readonly Blob[]): void;
}

/** 한 번에 고를 수 있는 사진 수 (2026-12-09 소유자 결정: 500 → 30). 아이폰에서 한꺼번에 읽는 시간과 메모리를 줄여요. 앱은 시스템 선택기에서 이 수까지만 고르게 해요. */
export const PHOTO_PICK_MAX = 30;

export const ACCEPT = 'image/jpeg,image/png,image/webp,image/heic,image/heif,.jpg,.jpeg,.png,.webp,.heic,.heif';

// ───────────────────────── 지문 ─────────────────────────

const toHex = (buffer: ArrayBuffer) => Array.from(new Uint8Array(buffer), (byte) => byte.toString(16).padStart(2, '0')).join('');

/** SHA-256 hex. 보안 컨텍스트가 아니어서 SubtleCrypto가 없으면 FNV-1a 두 벌로 대신해요. */
export async function fingerprint(data: ArrayBuffer): Promise<string> {
  const subtle = typeof crypto !== 'undefined' ? crypto.subtle : undefined;
  if (subtle) return toHex(await subtle.digest('SHA-256', data));
  const bytes = new Uint8Array(data);
  let a = 0x811c9dc5;
  let b = 0x01000193 ^ bytes.length;
  for (let index = 0; index < bytes.length; index += 1) {
    const byte = bytes[index] ?? 0;
    a = Math.imul(a ^ byte, 16777619);
    b = Math.imul(b ^ byte, 2246822519);
  }
  return `fnv-${bytes.length.toString(16)}-${(a >>> 0).toString(16)}${(b >>> 0).toString(16)}`;
}

// ───────────────────────── 웹 구현 ─────────────────────────

function pickWithInput(): Promise<File[]> {
  return new Promise((resolve) => {
    const input = document.createElement('input');
    input.type = 'file';
    input.multiple = true;
    input.accept = ACCEPT;
    input.hidden = true;
    input.setAttribute('aria-label', '여행 사진 파일 선택');
    let settled = false;
    const finish = (files: File[]) => {
      if (settled) return;
      settled = true;
      window.removeEventListener('focus', onFocus);
      input.remove();
      resolve(files);
    };
    // 'cancel' 이벤트가 없는 브라우저: 창에 포커스가 돌아오고 잠시 뒤에도 변화가 없으면 취소로 봐요
    const onFocus = () => setTimeout(() => finish(Array.from(input.files ?? [])), 1500);
    input.addEventListener('change', () => finish(Array.from(input.files ?? [])));
    input.addEventListener('cancel', () => finish([]));
    window.addEventListener('focus', onFocus, { once: true });
    document.body.append(input);
    input.click();
  });
}

async function analyseFile(file: File): Promise<AnalyseResult> {
  const fileName = file.name || '이름 없는 사진';
  const fail = (problem: PhotoProblem, message: string): AnalyseResult => ({ ok: false, failure: { fileName, problem, message } });
  let head: Uint8Array;
  try {
    head = new Uint8Array(await file.slice(0, 32).arrayBuffer());
  } catch {
    return fail('unreadable', '파일을 읽지 못했어요. 기기에 사진이 그대로 있는지 확인해 주세요.');
  }
  const check = checkPhotoFile(fileName, file.size, head);
  if (!check.ok || !check.format) return fail(check.problem ?? 'unknown-format', check.message ?? '이 파일은 가져올 수 없어요.');

  let data: ArrayBuffer;
  try {
    data = await file.arrayBuffer();
  } catch {
    return fail('unreadable', '파일을 읽지 못했어요. 기기에 사진이 그대로 있는지 확인해 주세요.');
  }
  const [hash, facts] = await Promise.all([fingerprint(data), readPhotoFacts(data)]);
  try {
    const { thumb, width, height } = await renderThumb(file);
    return { ok: true, photo: { file, fileName, size: file.size, format: check.format, hash, facts, preview: thumb, width, height } };
  } catch {
    return fail('unreadable', '사진을 열지 못했어요. 파일이 손상됐을 수 있어요. 원본을 다시 골라 주세요.');
  }
}

export const webPhotoPlatform: PhotoPlatform = {
  kind: 'web',
  maxBatch: PHOTO_PICK_MAX,
  pick: pickWithInput,
  analyse: (file) => analyseFile(file),
  render: renderPhoto,
  release: () => undefined,
};

// ───────────────────────── 앱 사진 선택기 (iOS 앱) ─────────────────────────

/** 앱에서 고른 사진의 자리표 File → 앱의 사진 정보 */
const nativePicks = new WeakMap<Blob, NativePickedPhoto>();

const NATIVE_UNREADABLE = '앱에서 사진을 받아 오지 못했어요. 사진을 다시 골라 주세요.';
/** 앱 사진 선택기가 오류·바쁨·응답 없음으로 끝났을 때 (취소·거절과 달라요) */
export const NATIVE_PICK_FAILED = '앱에서 사진을 고르지 못했어요. 다시 눌러 주세요.';
const NATIVE_PICK_ERROR_RE = /^native-pick-[a-z]+$/;

/** pick()이 거부된 이유가 앱 고르기 실패면 그 안내, 아니면 null(화면이 원래 안내를 써요) */
export function pickFailureMessage(error: unknown): string | null {
  return error instanceof Error && NATIVE_PICK_ERROR_RE.test(error.message) ? NATIVE_PICK_FAILED : null;
}

export const PHOTO_ACCESS_WEB = '사진은 고를 때마다 선택창이 열려요. 따로 허용할 필요가 없어요.';
export const PHOTO_ACCESS_NATIVE = '사진 위치를 읽으려고 처음 고를 때 사진 보관함 권한을 물어요. 거절해도 사진은 넣을 수 있어요.';

/** 설정의 사진 권한 안내. 앱 사진 선택기가 있으면(iOS 앱) 사진 보관함 권한을 묻는다고 알려요. */
export function photoAccessMessage(): string {
  return nativePhotosAvailable() ? PHOTO_ACCESS_NATIVE : PHOTO_ACCESS_WEB;
}

/** 시스템 권한 창이 뜨기 전에 보여 줄 이유 한 줄. 웹 고르기는 권한 창이 없어서 null. */
export function systemPhotoAskNote(): string | null {
  return nativePhotosAvailable() ? '고르기 창 전에 iPhone이 사진 보관함 권한을 한 번 물어요. 사진의 촬영 위치를 읽으려는 거예요. 거절해도 사진은 넣을 수 있어요.' : null;
}

function placeholderFor(photo: NativePickedPhoto): File {
  const file = new File([], photo.name, { type: photo.mime, lastModified: 0 });
  nativePicks.set(file, photo);
  return file;
}

/** 앱이 고른 사진이면 그 정보 (테스트·화면은 몰라도 돼요) */
export function nativePickOf(file: Blob): NativePickedPhoto | undefined {
  return nativePicks.get(file);
}

async function pickPhotos(): Promise<File[]> {
  if (!nativePhotosAvailable()) return pickWithInput();
  const result = await pickNativePhotos(webPhotoPlatform.maxBatch);
  if (result.ok) return result.photos.map(placeholderFor);
  if (result.reason === 'cancel') return [];
  // 앱 기능이 사라졌으면(거의 없어요) 웹 고르기로
  if (result.reason === 'unavailable') return pickWithInput();
  // 화면이 고르기 실패 안내를 보여 줘요(취소와 구분)
  throw new Error(`native-pick-${result.reason}`);
}

async function analysePhoto(file: File, options?: AnalyseOptions): Promise<AnalyseResult> {
  const native = nativePicks.get(file);
  if (!native) return analyseFile(file);
  // 크기는 앱이 알려 줬어요. 빈 파일·너무 큰 파일은 받아 오지 않고 같은 안내로 끝내요.
  if (native.size <= 0 || native.size > MAX_PHOTO_BYTES) {
    const check = checkPhotoFile(native.name, native.size, new Uint8Array(0));
    return { ok: false, failure: { fileName: native.name, problem: check.problem ?? 'unreadable', message: check.message ?? NATIVE_UNREADABLE } };
  }
  const read = await readNativePhoto(native);
  if (!read.ok) return { ok: false, failure: { fileName: native.name, problem: 'unreadable', message: NATIVE_UNREADABLE } };
  const result = await analyseFile(read.file);
  if (!result.ok) return result;
  // 저장 사본은 render에서 다시 받아 와요. 여기서는 자리표를 남겨 원본 바이트를 놓아줘요.
  const facts = options?.fileExifOnly ? result.photo.facts : withNativeLocation(result.photo.facts, native.location);
  return { ok: true, photo: { ...result.photo, file, facts } };
}

/** 이미 놓아준 앱 사진 (같은 ref를 두 번 보내지 않아요) */
const releasedPicks = new WeakSet<NativePickedPhoto>();

function releaseFiles(files: readonly Blob[]): void {
  const refs: string[] = [];
  for (const file of files) {
    const native = nativePicks.get(file);
    if (!native || releasedPicks.has(native)) continue;
    releasedPicks.add(native);
    refs.push(native.ref);
  }
  if (refs.length === 0) return;
  try {
    releaseNativePhotos(refs);
  } catch {
    /* 앱이 다음 고르기·시작 때 지워요 */
  }
}

async function renderAny(blob: Blob): Promise<Rendition> {
  const native = nativePicks.get(blob);
  if (!native) return renderPhoto(blob);
  const read = await readNativePhoto(native);
  if (!read.ok) throw new Error(`native-read-${read.reason}`);
  return renderPhoto(read.file);
}

/**
 * 지금 환경의 구현. 고르기는 부를 때마다 앱 사진 연결이 있는지 봐요(없으면 웹 파일 고르기).
 * 분석·저장 사본은 앱에서 고른 자리표 File이면 앱에서 바이트를 받아 오고, 아니면 웹 구현 그대로예요.
 */
export const photoPlatform: PhotoPlatform = {
  get kind() {
    return nativePhotosAvailable() ? 'native' : 'web';
  },
  maxBatch: webPhotoPlatform.maxBatch,
  pick: pickPhotos,
  analyse: analysePhoto,
  render: renderAny,
  release: releaseFiles,
};

/** 끌어놓기(DataTransfer)에서 파일만 꺼내요 */
export function filesFromDataTransfer(transfer: DataTransfer | null): File[] {
  if (!transfer) return [];
  return Array.from(transfer.files ?? []);
}

/** 끌어놓는 것이 파일인지 (텍스트·링크 끌기는 무시) */
export function isFileDrag(transfer: DataTransfer | null): boolean {
  return !!transfer && Array.from(transfer.types ?? []).includes('Files');
}

/** 큰 작업 사이에 화면이 숨 쉴 틈을 줘요 */
export function yieldToUi(): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, 0));
}
