/** 프로필 사진: 형식·크기를 확인하고 캔버스로 줄여요 (원본은 저장하지 않아요). */
import { LIMITS } from '@/domain/types';

export const PROFILE_FULL_EDGE = 1200;
export const PROFILE_THUMB_EDGE = 320;
const ACCEPTED = ['image/jpeg', 'image/png', 'image/webp'];

export class ProfileImageError extends Error {}

export function validateImageFile(file: File): void {
  if (!ACCEPTED.includes(file.type)) throw new ProfileImageError('JPEG, PNG, WebP 사진만 쓸 수 있어요. 다른 사진을 골라 주세요.');
  if (file.size > LIMITS.maxPhotoBytes) throw new ProfileImageError('사진이 너무 커요. 20MB 이하로 골라 주세요.');
  if (file.size === 0) throw new ProfileImageError('빈 파일이에요. 다른 사진을 골라 주세요.');
}

async function decode(file: File): Promise<{
  source: CanvasImageSource;
  width: number;
  height: number;
  release: () => void;
}> {
  if (typeof createImageBitmap === 'function') {
    try {
      const bitmap = await createImageBitmap(file, {
        imageOrientation: 'from-image',
      });
      return {
        source: bitmap,
        width: bitmap.width,
        height: bitmap.height,
        release: () => bitmap.close(),
      };
    } catch {
      // 아래 <img> 경로로 다시 시도
    }
  }
  const url = URL.createObjectURL(file);
  try {
    const image = new Image();
    image.decoding = 'async';
    image.src = url;
    await image.decode();
    return {
      source: image,
      width: image.naturalWidth,
      height: image.naturalHeight,
      release: () => URL.revokeObjectURL(url),
    };
  } catch {
    URL.revokeObjectURL(url);
    throw new ProfileImageError('사진을 열지 못했어요. 다른 사진을 골라 주세요.');
  }
}

function toBlob(canvas: HTMLCanvasElement, quality: number): Promise<Blob> {
  return new Promise((resolve, reject) => {
    canvas.toBlob((blob) => (blob ? resolve(blob) : reject(new ProfileImageError('사진을 줄이지 못했어요. 다른 사진을 골라 주세요.'))), 'image/jpeg', quality);
  });
}

export interface ResizedProfileImage {
  full: Blob;
  thumb: Blob;
  width: number;
  height: number;
}

export async function resizeProfileImage(file: File): Promise<ResizedProfileImage> {
  validateImageFile(file);
  const decoded = await decode(file);
  try {
    if (decoded.width < 1 || decoded.height < 1) throw new ProfileImageError('사진을 열지 못했어요. 다른 사진을 골라 주세요.');
    const render = async (edge: number, quality: number) => {
      const scale = Math.min(1, edge / Math.max(decoded.width, decoded.height));
      const width = Math.max(1, Math.round(decoded.width * scale));
      const height = Math.max(1, Math.round(decoded.height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = width;
      canvas.height = height;
      const context = canvas.getContext('2d');
      if (!context) throw new ProfileImageError('이 브라우저에서는 사진을 줄일 수 없어요.');
      context.fillStyle = '#ffffff'; // 투명 PNG가 검게 나오지 않게
      context.fillRect(0, 0, width, height);
      context.drawImage(decoded.source, 0, 0, width, height);
      return { blob: await toBlob(canvas, quality), width, height };
    };
    const full = await render(PROFILE_FULL_EDGE, 0.85);
    const thumb = await render(PROFILE_THUMB_EDGE, 0.8);
    return {
      full: full.blob,
      thumb: thumb.blob,
      width: full.width,
      height: full.height,
    };
  } finally {
    decoded.release();
  }
}
