/**
 * 사진 파일 형식 판정 (매직 바이트) — 파일 이름이나 브라우저가 알려 준 MIME을 믿지 않아요.
 * 순수 함수라 브라우저 밖에서도 돌아가요.
 */
export type PhotoFormat = 'jpeg' | 'png' | 'webp' | 'heic';

export const FORMAT_LABEL: Record<PhotoFormat, string> = {
  jpeg: 'JPEG',
  png: 'PNG',
  webp: 'WebP',
  heic: 'HEIC/HEIF',
};

const EXTENSIONS: Record<string, PhotoFormat> = {
  jpg: 'jpeg',
  jpeg: 'jpeg',
  jpe: 'jpeg',
  jfif: 'jpeg',
  png: 'png',
  webp: 'webp',
  heic: 'heic',
  heif: 'heic',
  hif: 'heic',
};

const HEIC_BRANDS = new Set(['heic', 'heix', 'hevc', 'hevx', 'heim', 'heis', 'mif1', 'msf1', 'avci']);

const ascii = (bytes: Uint8Array, from: number, to: number) => String.fromCharCode(...bytes.subarray(from, to));

/** 앞쪽 바이트(12바이트 이상)로 형식을 판정해요. 모르면 null. */
export function sniffPhotoFormat(head: Uint8Array): PhotoFormat | null {
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return 'jpeg';
  if (head.length >= 8 && [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a].every((byte, index) => head[index] === byte)) return 'png';
  if (head.length >= 12 && ascii(head, 0, 4) === 'RIFF' && ascii(head, 8, 12) === 'WEBP') return 'webp';
  if (head.length >= 12 && ascii(head, 4, 8) === 'ftyp' && HEIC_BRANDS.has(ascii(head, 8, 12))) return 'heic';
  return null;
}

/** 파일 이름의 확장자가 가리키는 형식. 확장자가 없으면 undefined, 사진이 아닌 확장자면 null. */
export function extensionFormat(fileName: string): PhotoFormat | null | undefined {
  const dot = fileName.lastIndexOf('.');
  if (dot <= 0 || dot === fileName.length - 1) return undefined;
  return EXTENSIONS[fileName.slice(dot + 1).toLowerCase()] ?? null;
}

export type PhotoProblem = 'empty' | 'too-large' | 'unknown-format' | 'extension-mismatch' | 'heic' | 'unreadable';

export const MAX_PHOTO_BYTES = 20 * 1024 * 1024;

export interface FormatCheck {
  ok: boolean;
  format?: PhotoFormat;
  problem?: PhotoProblem;
  message?: string;
}

/**
 * 크기·형식·확장자를 검사해요. 이 앱이 표시할 수 있는 형식(JPEG·PNG·WebP)만 통과해요.
 * 확장자가 없는 파일(일부 앱에서 끌어온 사진)은 바이트만 보고 판정해요.
 */
export function checkPhotoFile(fileName: string, size: number, head: Uint8Array): FormatCheck {
  if (size <= 0) return { ok: false, problem: 'empty', message: '빈 파일이에요. 원본 사진을 다시 골라 주세요.' };
  if (size > MAX_PHOTO_BYTES) return { ok: false, problem: 'too-large', message: '사진 한 장은 20MB 이하로 골라 주세요.' };
  const format = sniffPhotoFormat(head);
  const byName = extensionFormat(fileName);
  if (!format) {
    return { ok: false, problem: 'unknown-format', message: '실제 파일 형식을 알 수 없어요. JPEG·PNG·WebP 사진으로 골라 주세요.' };
  }
  if (byName === null || (byName !== undefined && byName !== format)) {
    const ext = fileName.slice(fileName.lastIndexOf('.') + 1).toLowerCase();
    return {
      ok: false,
      format,
      problem: 'extension-mismatch',
      message: `파일 이름은 .${ext}인데 실제 형식은 ${FORMAT_LABEL[format]}예요. 원본 파일을 다시 골라 주세요.`,
    };
  }
  if (format === 'heic') {
    return {
      ok: false,
      format,
      problem: 'heic',
      message: 'HEIC/HEIF 사진은 이 브라우저에서 아직 열 수 없어요. 사진 앱에서 JPEG로 내보낸 뒤 다시 골라 주세요.',
    };
  }
  return { ok: true, format };
}
