/** 배경 사진 두 장(노을·파란 바다)을 화면을 옮길 때마다 번갈아 보여 주는 순수 로직과 작은 DOM 도우미. */

export type BgVariant = 'sunset' | 'blue';
export type BgWidth = 768 | 1280 | 1920;

export const BG_STORAGE_KEY = 'ttotteona:bg';

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

export function nextVariant(variant: BgVariant): BgVariant {
  return variant === 'sunset' ? 'blue' : 'sunset';
}

function defaultStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/** 마지막으로 보여 준 변형. 저장소가 없거나 값이 이상하면 null. */
export function readStoredVariant(storage: StorageLike | null = defaultStorage()): BgVariant | null {
  try {
    const value = storage?.getItem(BG_STORAGE_KEY);
    return value === 'sunset' || value === 'blue' ? value : null;
  } catch {
    return null;
  }
}

/** 저장에 실패해도 조용히 넘어가요. 성공 여부를 돌려줘요. */
export function writeStoredVariant(variant: BgVariant, storage: StorageLike | null = defaultStorage()): boolean {
  try {
    if (!storage) return false;
    storage.setItem(BG_STORAGE_KEY, variant);
    return true;
  } catch {
    return false;
  }
}

/** 이번에 페이지를 열 때 보여 줄 변형: 지난번과 다른 쪽. 읽을 수 없으면 sunset. */
export function chooseLoadVariant(storage: StorageLike | null = defaultStorage()): BgVariant {
  const last = readStoredVariant(storage);
  return last ? nextVariant(last) : 'sunset';
}

export function bgUrl(variant: BgVariant, width: BgWidth): string {
  return `/bg/${variant === 'sunset' ? 'sea' : 'sea-blue'}-${width}.webp`;
}

/** CSS 구간(≤767 / ≤1399 / 그 위)과 같은 기준. */
export function bgWidthForViewport(viewportWidth: number): BgWidth {
  if (viewportWidth <= 767) return 768;
  if (viewportWidth <= 1399) return 1280;
  return 1920;
}

const PRELOAD_MEDIA: { width: BgWidth; media: string }[] = [
  { width: 768, media: '(max-width: 767px)' },
  { width: 1280, media: '(min-width: 768px) and (max-width: 1399px)' },
  { width: 1920, media: '(min-width: 1400px)' },
];

let loadVariant: BgVariant | null = null;

/** 이번 로드의 변형(처음 부를 때 한 번 정하고 저장해요). */
export function getLoadVariant(): BgVariant {
  if (!loadVariant) {
    loadVariant = chooseLoadVariant();
    writeStoredVariant(loadVariant);
  }
  return loadVariant;
}

/** 이번 로드에 쓸 사진만 media 조건으로 preload. 앱보다 먼저 불러요. */
export function preloadLoadVariant(): void {
  const variant = getLoadVariant();
  for (const { width, media } of PRELOAD_MEDIA) {
    const link = document.createElement('link');
    link.rel = 'preload';
    link.as = 'image';
    link.href = bgUrl(variant, width);
    link.media = media;
    link.setAttribute('fetchpriority', 'high');
    document.head.appendChild(link);
  }
}

/** 다른 변형을 첫 렌더 뒤 한가할 때 낮은 우선순위로 받아 둬요. 다 받으면 onReady. */
export function warmOtherVariant(current: BgVariant, onReady: () => void): () => void {
  let cancelled = false;
  const run = () => {
    if (cancelled) return;
    const image = new Image();
    image.decoding = 'async';
    image.setAttribute('fetchpriority', 'low');
    image.onload = () => {
      if (!cancelled) onReady();
    };
    image.src = bgUrl(nextVariant(current), bgWidthForViewport(window.innerWidth));
  };
  if (typeof window.requestIdleCallback === 'function') {
    const id = window.requestIdleCallback(run, { timeout: 4000 });
    return () => {
      cancelled = true;
      window.cancelIdleCallback(id);
    };
  }
  const id = window.setTimeout(run, 1200);
  return () => {
    cancelled = true;
    window.clearTimeout(id);
  };
}
