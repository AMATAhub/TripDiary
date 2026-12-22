/** 여행 카드 만들기: 서체·사진을 준비하고 캔버스에 그려 JPEG로 돌려줘요. 네트워크로 보내는 것은 없어요(서체 파일만 우리 도메인에서 받아요). */
import { CARD_HEIGHT, CARD_QUALITY, CARD_WIDTH, type CardFonts, type CardImages, drawCard } from './draw';
import type { CardStyle, TripCardContent } from './model';

export type ReadPhoto = (id: string) => Promise<Blob | undefined>;

/** 사진 모양: 배경 1장 + 작은 사진 3장 */
const PHOTO_STYLE_MAX = 4;
/** 파일이 없는 사진을 이만큼까지 건너뛰며 찾아요 */
const MAX_READS = 24;
/** 폴라로이드는 작게 풀어 메모리를 아껴요 */
const STOP_IMAGE_WIDTH = 720;

export function cardFonts(root: HTMLElement = document.documentElement): CardFonts {
  const style = getComputedStyle(root);
  const body = style.getPropertyValue('--font-body').trim() || 'sans-serif';
  return { body, display: style.getPropertyValue('--font-display').trim() || body };
}

/** 카드에 나오는 글자 조각만 받아 둬요. 못 받으면(오프라인 등) 기기 서체로 그려요 */
async function loadFonts(fonts: CardFonts, content: TripCardContent): Promise<void> {
  if (!document.fonts) return;
  const words = [content.title, content.cities, content.dates, content.nights, ...content.stops.map((stop) => stop.name), '그리고 곳 더 0123456789 여행 다녀온 사진 장 도시 일 동안 여행했어요 을 다녀왔어요 TripDiary로 남긴 …·']
    .filter(Boolean)
    .join(' ');
  const wait = new Promise<void>((resolve) => setTimeout(resolve, 4_000));
  const load = Promise.allSettled([document.fonts.load(`400 60px ${fonts.display}`, words), document.fonts.load(`500 40px ${fonts.body}`, words), document.fonts.load(`700 60px ${fonts.body}`, words), document.fonts.load(`800 60px ${fonts.body}`, words)]);
  await Promise.race([load, wait]);
}

async function decode(blob: Blob, width?: number): Promise<ImageBitmap | null> {
  try {
    return await createImageBitmap(blob, { imageOrientation: 'from-image', ...(width ? { resizeWidth: width, resizeQuality: 'high' as const } : {}) });
  } catch {
    return null;
  }
}

/** 차례대로 읽어 파일이 있는 사진만 count장 */
async function firstReadable(ids: readonly string[], count: number, read: ReadPhoto, width?: number): Promise<ImageBitmap[]> {
  const out: ImageBitmap[] = [];
  for (const id of ids.slice(0, MAX_READS)) {
    if (out.length >= count) break;
    const blob = await read(id).catch(() => undefined);
    const image = blob ? await decode(blob, width) : null;
    if (image) out.push(image);
  }
  return out;
}

export async function renderCard(style: CardStyle, content: TripCardContent, read: ReadPhoto): Promise<Blob> {
  const fonts = cardFonts();
  const opened: ImageBitmap[] = [];
  try {
    const images: { stops: Map<number, ImageBitmap>; photos: ImageBitmap[] } = { stops: new Map(), photos: [] };
    if (style === 'route') {
      for (const stop of content.stops) {
        const [image] = await firstReadable(stop.photoIds, 1, read, STOP_IMAGE_WIDTH);
        if (!image) continue;
        opened.push(image);
        images.stops.set(stop.no, image);
      }
    } else if (style === 'photo') {
      images.photos = await firstReadable(content.photoIds, PHOTO_STYLE_MAX, read);
      opened.push(...images.photos);
      if (images.photos.length === 0) throw new Error('no-photo-file');
    }
    await loadFonts(fonts, content);
    const canvas = document.createElement('canvas');
    canvas.width = CARD_WIDTH;
    canvas.height = CARD_HEIGHT;
    const ctx = canvas.getContext('2d');
    if (!ctx) throw new Error('canvas-unavailable');
    drawCard(ctx, style, content, images satisfies CardImages, fonts);
    return await new Promise<Blob>((resolve, reject) => {
      canvas.toBlob(
        (blob) => {
          // 메모리를 바로 돌려줘요
          canvas.width = 0;
          canvas.height = 0;
          if (blob) resolve(blob);
          else reject(new Error('encode-failed'));
        },
        'image/jpeg',
        CARD_QUALITY,
      );
    });
  } finally {
    for (const image of opened) image.close();
  }
}
