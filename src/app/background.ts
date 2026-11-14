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

let loadVariant: BgVariant | null = null;

/** 이번 로드의 변형(처음 부를 때 한 번 정하고 저장해요). */
export function getLoadVariant(): BgVariant {
  if (!loadVariant) {
    loadVariant = chooseLoadVariant();
    writeStoredVariant(loadVariant);
  }
  return loadVariant;
}

let loadImage: HTMLImageElement | null = null;

/**
 * 이번 로드에 쓸 사진을 앱보다 먼저 받기 시작해요.
 * `<link rel=preload>`를 쓰지 않아요: 첫 화면이 뜨기 전에 화면을 옮기거나(배경이 바뀜) 첫 렌더가 늦으면
 * "preloaded but not used" 경고가 나고 받은 사진이 버려졌어요(AUDIT P29). Image 객체로 받으면 그 자체가
 * 쓰는 쪽이라 경고가 없고, 같은 주소를 CSS 배경이 그대로 캐시에서 써요. 이번 변형의 층은 화면을 옮겨도
 * 배경 사진을 계속 달고 있어서(Shell의 data-keep) 받은 사진이 버려지지 않아요.
 */
export function preloadLoadVariant(): string | null {
  const variant = getLoadVariant();
  if (typeof Image === 'undefined') return null;
  const image = new Image();
  image.decoding = 'async';
  // 낮은 우선순위: 첫 화면 JS·화면 코드·첫 화면 사진(LCP)과 대역폭을 다투지 않게 해요. 흐린 배경이라
  // 조금 늦게 와도 셸 색 위에 그대로 나타나요(자리 변화 없음).
  image.setAttribute('fetchpriority', 'low');
  image.src = bgUrl(variant, bgWidthForViewport(window.innerWidth));
  loadImage = image; // 받는 동안 가비지 컬렉션으로 요청이 끊기지 않게 잡아 둬요.
  return loadImage.src;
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
