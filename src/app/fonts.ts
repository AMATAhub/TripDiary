/** index.html이 preload로 미리 받아 두는 서체 CSS. 두 곳을 같이 고쳐요. */
export const FONT_STYLESHEETS = ['/fonts/pretendard.css', '/fonts/gaegu.css'] as const;

/** preload 경고("preloaded but not used within a few seconds")가 나기 전에는 꼭 붙여요. */
const MAX_DEFER_AFTER_LOAD_MS = 2500;

/**
 * 서체 CSS를 붙여요. index.html의 `<link rel="preload" as="style">`가 이미 받아 둔 것을 그대로 써요(다시 받지 않아요).
 * 이미 붙어 있으면 아무것도 하지 않아요.
 */
export function attachFontStylesheets(doc: Document = document): void {
  for (const href of FONT_STYLESHEETS) {
    const exists = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((link) => link.getAttribute('href') === href);
    if (exists) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    doc.head.appendChild(link);
  }
}

type TimingLike = Pick<PerformanceResourceTiming, 'transferSize' | 'decodedBodySize'> & { deliveryType?: string };

/** 서체 CSS를 HTTP 캐시에서 받았는지(= 서체 파일도 캐시에 있을 가능성이 높은 재방문). 아직 다 못 받았으면 false. */
export function fontsLikelyCached(entriesFor: (url: string) => readonly TimingLike[] = defaultEntries): boolean {
  return FONT_STYLESHEETS.every((href) => {
    const entry = entriesFor(new URL(href, window.location.href).href).at(-1);
    if (!entry) return false;
    return entry.deliveryType === 'cache' || (entry.transferSize === 0 && entry.decodedBodySize > 0);
  });
}

function defaultEntries(url: string): readonly TimingLike[] {
  try {
    return performance.getEntriesByName(url, 'resource') as PerformanceResourceTiming[];
  } catch {
    return [];
  }
}

/**
 * 서체를 언제 붙일지 정해요. 첫 화면이 DOM에 들어간 뒤(App의 첫 effect)에 불러요.
 * - 재방문(서체 CSS가 캐시에서 옴)이거나 첫 화면에 우선순위 사진이 없으면: 바로 붙여요.
 *   (글자가 주인공인 화면은 칸 높이가 글자에 따라 바뀌어서, 늦게 붙이면 글꼴이 바뀔 때 자리가 밀려요 — CLS)
 * - 첫 방문이고 첫 화면에 아직 덜 받은 우선순위 사진(fetchpriority=high, LCP 후보 — 홈 카드처럼 칸 크기가
 *   고정된 곳에만 써요)이 있으면: 그 사진을 다 받은 뒤에 붙여요. 서체 파일(화면당 10여 개, 300KB 안팎)이
 *   첫 화면 사진과 대역폭을 다투지 않게 해요. 그동안 글자는 기본 서체로 보여요(font-display: swap).
 *   늦어도 load 뒤 2.5초에는 붙여요.
 */
export function scheduleFontStylesheets(doc: Document = document): () => void {
  const pending = [...doc.querySelectorAll<HTMLImageElement>('img[fetchpriority="high"]')].filter((image) => !image.complete);
  if (pending.length === 0 || fontsLikelyCached()) {
    attachFontStylesheets(doc);
    return () => undefined;
  }
  let done = false;
  let timer: number | null = null;
  const attach = () => {
    if (done) return;
    done = true;
    cleanup();
    attachFontStylesheets(doc);
  };
  const cap = () => {
    timer = window.setTimeout(attach, MAX_DEFER_AFTER_LOAD_MS);
  };
  let left = pending.length;
  const settle = () => {
    left -= 1;
    if (left === 0) attach();
  };
  const cleanup = () => {
    window.removeEventListener('load', cap);
    if (timer !== null) window.clearTimeout(timer);
    for (const image of pending) {
      image.removeEventListener('load', settle);
      image.removeEventListener('error', settle);
    }
  };
  if (doc.readyState === 'complete') cap();
  else window.addEventListener('load', cap, { once: true });
  for (const image of pending) {
    image.addEventListener('load', settle, { once: true });
    image.addEventListener('error', settle, { once: true });
  }
  // 화면이 사라져도(StrictMode 재마운트 등) 서체는 꼭 붙여요.
  return attach;
}
