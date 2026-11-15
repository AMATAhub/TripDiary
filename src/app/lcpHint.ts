/**
 * 첫 화면 사진(LCP) 미리 받기 힌트.
 *
 * 첫 화면의 우선순위 사진(`<Cover priority>`)은 저장소를 열고, 화면 코드를 받고, 그린 다음에야 요청돼요(왕복 3번 뒤).
 * 그래서 주소마다 "지난번에 이 화면의 우선순위 사진이 무엇이었는지"를 localStorage에 적어 두고, 다음에 열 때
 * boot.ts가 앱 코드보다 먼저 같은 srcset·sizes로 받기 시작해요. 브라우저가 화면 폭에 맞는 후보를 똑같이 골라서
 * 나중에 그려지는 `<img>`는 받아 둔 것을 그대로 써요.
 *
 * - 정적 사진(`/img/*.webp`)만 적어요. 내 사진(blob:)은 탭을 닫으면 사라져서 적지 않아요.
 * - 읽은 값은 믿지 않아요: 형식이 맞지 않거나 `/img/` 밖 주소가 섞이면 통째로 버려요.
 * - 처음 여는 브라우저(배경 기록조차 없음)는 첫 실행 샘플 여행(교토)의 사진을 받아요(FIRST_RUN_HINTS).
 *   그 사진은 src/data/seed.ts의 샘플 여행 표지·첫 장소 사진과 같아야 해요(단위 테스트가 확인해요).
 *
 * 이 파일은 아무것도 import하지 않아요(boot.ts가 앱 코드 없이 혼자 실행돼요).
 */

export interface ImageHint {
  src: string;
  srcset?: string;
  sizes?: string;
}

export const LCP_HINT_KEY = 'ttotteona:lcp';
/** 배경 사진 기록(src/app/background.ts의 BG_STORAGE_KEY). 이 앱을 한 번이라도 연 브라우저인지 보는 데 써요. */
const SEEN_KEY = 'ttotteona:bg';
/** 기억하는 주소 수와 주소마다 사진 수 */
const MAX_PAGES = 8;
const MAX_IMAGES = 2;

const SAFE_URL = /^\/img\/[a-z0-9-]+\.webp$/;
const SAFE_SIZES = /^[\w\s().,:%-]{1,120}$/;

/**
 * 첫 실행: 홈 = 사진 카드의 예시 사진(첫 화면의 가장 큰 사진이자 홈의 유일한 우선순위 사진, PhotoReelCard의 PHOTO_REEL_SAMPLE·PHOTO_REEL_SIZES),
 * 다이어리 = 배너(TripBanner의 BANNER_SIZES)
 */
export const FIRST_RUN_HINTS: Readonly<Record<string, readonly ImageHint[]>> = {
  '/': [{ src: '/img/kyoto-b.webp', srcset: '/img/kyoto-b-480.webp 480w, /img/kyoto-b-720.webp 720w, /img/kyoto-b.webp 900w', sizes: '(max-width: 767px) calc(100vw - 64px), (max-width: 1199px) 90vw, 34vw' }],
  '/diary': [{ src: '/img/kyoto-a.webp', srcset: '/img/kyoto-a-480.webp 480w, /img/kyoto-a-720.webp 720w, /img/kyoto-a.webp 900w', sizes: '(max-width: 767px) calc(100vw - 28px), 900px' }],
};

/** 힌트를 나누는 주소 키: 경로 + 여행 선택(?trip=). 다른 쿼리(debug 등)는 무시해요. */
export function hintKey(pathname: string, search: string): string {
  const path = pathname.replace(/\/+$/, '') || '/';
  let trip: string | null;
  try {
    trip = new URLSearchParams(search).get('trip');
  } catch {
    trip = null;
  }
  return trip ? `${path}?trip=${trip}` : path;
}

function isSafeSrcset(srcset: string): boolean {
  const parts = srcset.split(',').map((part) => part.trim());
  return parts.length > 0 && parts.length <= 4 && parts.every((part) => /^\S+ \d{2,4}w$/.test(part) && SAFE_URL.test(part.split(' ')[0] ?? ''));
}

/** 믿을 수 있는 힌트 하나로 고르거나 null */
export function sanitizeHint(value: unknown): ImageHint | null {
  if (!value || typeof value !== 'object') return null;
  const { src, srcset, sizes } = value as Record<string, unknown>;
  if (typeof src !== 'string' || !SAFE_URL.test(src)) return null;
  if (srcset !== undefined && (typeof srcset !== 'string' || !isSafeSrcset(srcset))) return null;
  if (sizes !== undefined && (typeof sizes !== 'string' || !SAFE_SIZES.test(sizes))) return null;
  return { src, ...(srcset ? { srcset } : {}), ...(sizes ? { sizes } : {}) };
}

type StorageLike = Pick<Storage, 'getItem' | 'setItem'>;

function defaultStorage(): StorageLike | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

type HintTable = Array<[string, ImageHint[]]>;

function readTable(storage: StorageLike | null): HintTable {
  try {
    const raw = storage?.getItem(LCP_HINT_KEY);
    if (!raw) return [];
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const table: HintTable = [];
    for (const row of parsed.slice(0, MAX_PAGES)) {
      if (!Array.isArray(row) || typeof row[0] !== 'string' || !Array.isArray(row[1])) continue;
      const hints = (row[1] as unknown[]).slice(0, MAX_IMAGES).map(sanitizeHint);
      if (hints.length > 0 && hints.every((hint) => hint !== null)) table.push([row[0], hints as ImageHint[]]);
    }
    return table;
  } catch {
    return [];
  }
}

/** 이 주소에서 미리 받을 사진들. 기록이 없으면: 처음 여는 브라우저면 첫 실행 샘플 사진, 아니면 없음. */
export function hintsFor(key: string, storage: StorageLike | null = defaultStorage()): readonly ImageHint[] {
  const row = readTable(storage).find(([page]) => page === key);
  if (row) return row[1];
  let firstVisit: boolean;
  try {
    firstVisit = !!storage && storage.getItem(SEEN_KEY) === null && storage.getItem(LCP_HINT_KEY) === null;
  } catch {
    firstVisit = false;
  }
  return firstVisit ? (FIRST_RUN_HINTS[key] ?? []) : [];
}

/**
 * 우선순위 사진을 받았을 때 불러요. 지금 화면에 있는 우선순위 사진 목록(hints)으로 이 주소의 기록을 갈아 끼워요
 * (데이터가 바뀌어 사진이 달라지면 지난 사진을 더 받지 않게). 정적 사진이 아닌 것은 빼요.
 */
export function recordHints(key: string, hints: readonly ImageHint[], storage: StorageLike | null = defaultStorage()): void {
  if (!storage) return;
  const safe = hints.map(sanitizeHint).filter((hint): hint is ImageHint => hint !== null).slice(0, MAX_IMAGES);
  const table = readTable(storage);
  const before = table.find(([page]) => page === key)?.[1];
  if (before && JSON.stringify(before) === JSON.stringify(safe)) return;
  const next: HintTable = table.filter(([page]) => page !== key);
  if (safe.length > 0) next.unshift([key, safe]);
  try {
    storage.setItem(LCP_HINT_KEY, JSON.stringify(next.slice(0, MAX_PAGES)));
  } catch {
    /* 저장하지 못해도 다음에 조금 늦게 받을 뿐이에요 */
  }
}

/** 문서에 지금 있는 우선순위 사진들(`img[fetchpriority="high"]`)의 받을 정보 */
export function priorityImagesIn(doc: Document): ImageHint[] {
  return [...doc.querySelectorAll<HTMLImageElement>('img[fetchpriority="high"]')].map((image) => ({
    src: image.getAttribute('src') ?? '',
    ...(image.getAttribute('srcset') ? { srcset: image.getAttribute('srcset') ?? '' } : {}),
    ...(image.getAttribute('sizes') ? { sizes: image.getAttribute('sizes') ?? '' } : {}),
  }));
}

const keep: HTMLImageElement[] = [];

/**
 * 힌트 사진을 높은 우선순위로 받기 시작해요. `<img>`와 같은 srcset·sizes를 줘서 브라우저가 같은 후보를 골라요.
 * `<link rel=preload>`를 쓰지 않아요: 화면이 바뀌어 쓰이지 않으면 콘솔 경고가 나요(AUDIT P29).
 */
export function preloadHints(hints: readonly ImageHint[]): string[] {
  if (typeof Image === 'undefined') return [];
  return hints.map((hint) => {
    const image = new Image();
    image.setAttribute('fetchpriority', 'high');
    // sizes·srcset을 src보다 먼저(속성 순서대로 후보를 골라요)
    if (hint.sizes) image.sizes = hint.sizes;
    if (hint.srcset) image.srcset = hint.srcset;
    image.src = hint.src;
    keep.push(image); // 받는 동안 가비지 컬렉션으로 요청이 끊기지 않게 잡아 둬요
    return hint.src;
  });
}
