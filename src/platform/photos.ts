/**
 * 사진 가져오기 어댑터.
 *
 * 화면은 `PhotoPlatform` 인터페이스만 알아요. 웹 구현(파일 선택·끌어놓기)이 기본이고,
 * iOS 앱이 사진 연결(`photos.pick_v1`, ./native/photos.ts)을 알리면 고르기만 시스템 사진 선택기로 바꿔요.
 * 그때 고른 사진은 빈 자리표 File로 돌려주고, 분석·저장 사본을 만들 때 앱에서 원본 바이트를 받아 와요
 * (500장을 한꺼번에 메모리에 들고 있지 않게). 화면 코드는 갈래 없이 같은 함수를 불러요.
 *
 * 사진은 전부 기기 안에서 분석해요. 어떤 바이트도 서버로 보내지 않아요.
 */
import type { PhotoFacts } from '@/domain/photoMatch';
import { readPhotoFacts } from './exif';
import { type PhotoFormat, type PhotoProblem, MAX_PHOTO_BYTES, checkPhotoFile } from './photoFormat';
import { type Rendition, renderPhoto, renderThumb } from './imageResize';
import { type NativePickedPhoto, nativePhotosAvailable, pickNativePhotos, readNativePhoto, withNativeLocation } from './native/photos';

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

export interface PhotoPlatform {
  readonly kind: 'web' | 'native';
  /** 한 번에 고를 수 있는 최대 장수 */
  readonly maxBatch: number;
  /** 사진을 골라요. 취소하면 빈 배열 */
  pick(): Promise<File[]>;
  /** 형식 검사 → 지문 → EXIF → 미리보기 */
  analyse(file: File): Promise<AnalyseResult>;
  /** 저장용 사본 (긴 변 1600px JPEG + 썸네일) */
  render(file: Blob): Promise<Rendition>;
}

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
  maxBatch: 500,
  pick: pickWithInput,
  analyse: analyseFile,
  render: renderPhoto,
};

// ───────────────────────── 앱 사진 선택기 (iOS 앱) ─────────────────────────

/** 앱에서 고른 사진의 자리표 File → 앱의 사진 정보 */
const nativePicks = new WeakMap<Blob, NativePickedPhoto>();

const NATIVE_UNREADABLE = '앱에서 사진을 받아 오지 못했어요. 사진을 다시 골라 주세요.';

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

async function analysePhoto(file: File): Promise<AnalyseResult> {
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
  return { ok: true, photo: { ...result.photo, file, facts: withNativeLocation(result.photo.facts, native.location) } };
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
