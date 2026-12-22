/**
 * 사진 축소·재인코딩 (기기 안에서만). EXIF 방향을 반영해 그리고, 흰 바탕 JPEG로 저장해요.
 * 저장 사본에는 원본 EXIF(위치 등)가 남지 않아요.
 */

export const FULL_MAX_SIDE = 1600;
export const FULL_QUALITY = 0.86;
/** 썸네일은 짧은 변 기준 (정사각 격자에서 흐려 보이지 않게) */
export const THUMB_SHORT_SIDE = 320;
export const THUMB_QUALITY = 0.8;

/** 캔버스 바탕색 (투명 PNG를 JPEG로 바꿀 때). 화면 색이 아니라 파일 내용이에요. */
const JPEG_BACKGROUND = '#ffffff';

interface Decoded {
  source: CanvasImageSource;
  width: number;
  height: number;
  close: () => void;
}

async function decode(blob: Blob): Promise<Decoded> {
  if (typeof createImageBitmap === 'function') {
    const bitmap = await createImageBitmap(blob, { imageOrientation: 'from-image' });
    return { source: bitmap, width: bitmap.width, height: bitmap.height, close: () => bitmap.close() };
  }
  const url = URL.createObjectURL(blob);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return { source: image, width: image.naturalWidth, height: image.naturalHeight, close: () => undefined };
  } finally {
    URL.revokeObjectURL(url);
  }
}

function scaledSize(width: number, height: number, limit: number, by: 'long' | 'short'): { width: number; height: number } {
  const side = by === 'long' ? Math.max(width, height) : Math.min(width, height);
  const scale = side > limit ? limit / side : 1;
  return { width: Math.max(1, Math.round(width * scale)), height: Math.max(1, Math.round(height * scale)) };
}

function thumbSize(width: number, height: number): { width: number; height: number } {
  const byShort = scaledSize(width, height, THUMB_SHORT_SIDE, 'short');
  // 아주 긴 파노라마는 긴 변도 960px로 묶어요
  return scaledSize(byShort.width, byShort.height, 960, 'long');
}

function drawToBlob(source: CanvasImageSource, width: number, height: number, quality: number): Promise<Blob> {
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  const context = canvas.getContext('2d');
  if (!context) return Promise.reject(new Error('canvas-unavailable'));
  context.fillStyle = JPEG_BACKGROUND;
  context.fillRect(0, 0, width, height);
  context.imageSmoothingEnabled = true;
  context.imageSmoothingQuality = 'high';
  context.drawImage(source, 0, 0, width, height);
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => {
      // 메모리를 바로 돌려줘요
      canvas.width = 0;
      canvas.height = 0;
      if (blob) resolve(blob);
      else reject(new Error('encode-failed'));
    }, 'image/jpeg', quality);
  });
}

export interface Rendition {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

/** 썸네일만 (가져오기 미리보기용) — 디코딩이 되는지도 함께 확인해요 */
export async function renderThumb(blob: Blob): Promise<{ thumb: Blob; width: number; height: number }> {
  const decoded = await decode(blob);
  try {
    const size = thumbSize(decoded.width, decoded.height);
    const thumb = await drawToBlob(decoded.source, size.width, size.height, THUMB_QUALITY);
    return { thumb, width: decoded.width, height: decoded.height };
  } finally {
    decoded.close();
  }
}

/** 저장용 사본(긴 변 1600px)과 썸네일 */
export async function renderPhoto(blob: Blob): Promise<Rendition> {
  const decoded = await decode(blob);
  try {
    const fullSize = scaledSize(decoded.width, decoded.height, FULL_MAX_SIDE, 'long');
    const full = await drawToBlob(decoded.source, fullSize.width, fullSize.height, FULL_QUALITY);
    const small = thumbSize(decoded.width, decoded.height);
    const thumb = await drawToBlob(decoded.source, small.width, small.height, THUMB_QUALITY);
    return { full, thumb, width: fullSize.width, height: fullSize.height };
  } finally {
    decoded.close();
  }
}

/**
 * 사진 비슷함 비교용 작은 픽셀 (기기 안에서만): size×size로 줄여 RGBA 값을 돌려줘요. 못 읽으면 null.
 * 특징 계산은 src/domain/photoLook.ts(색·밝기)와 sceneNet.ts(장면, size 160)가 해요.
 */
export async function tinyPixels(blob: Blob, size = 16): Promise<Uint8ClampedArray | null> {
  // 사진을 그릴 수 없는 곳(테스트의 jsdom 등)에서는 비교하지 않아요 — 순서로만 묶어요
  if (typeof createImageBitmap !== 'function') return null;
  try {
    const decoded = await decode(blob);
    try {
      const canvas = document.createElement('canvas');
      canvas.width = size;
      canvas.height = size;
      const context = canvas.getContext('2d');
      if (!context) return null;
      context.imageSmoothingEnabled = true;
      context.imageSmoothingQuality = 'medium';
      context.drawImage(decoded.source, 0, 0, size, size);
      const data = context.getImageData(0, 0, size, size).data;
      canvas.width = 0;
      canvas.height = 0;
      return data;
    } finally {
      decoded.close();
    }
  } catch {
    return null;
  }
}
