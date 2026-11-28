import { afterPriorityImages } from './idle';

/** 디스플레이 서체(고유명사: 도시·나라·여행 이름·사용자 이름) 선택지. 'body'는 본문 서체(Pretendard)와 같게 — 서체 CSS를 하나 덜 받아요. */
export const DISPLAY_FONTS = ['gamja', 'jua', 'body'] as const;
export type DisplayFont = (typeof DISPLAY_FONTS)[number];
export const DEFAULT_DISPLAY_FONT: DisplayFont = 'gamja';

/** 이 기기의 디스플레이 서체 선택을 적어 두는 키. 설정(preferences.displayFont)과 같은 값을 앱 코드보다 먼저 읽으려고 따로 적어요. */
export const DISPLAY_FONT_KEY = 'ttotteona:display-font';

/** 서체 CSS (public/fonts). 본문 서체는 늘, 디스플레이 서체는 고른 것 하나만 받아요. */
const DISPLAY_SHEETS: Record<DisplayFont, string | null> = { gamja: '/fonts/gamja-flower.css', jua: '/fonts/jua.css', body: null };
const BODY_SHEET = '/fonts/pretendard.css';

export function isDisplayFont(value: unknown): value is DisplayFont {
  return typeof value === 'string' && (DISPLAY_FONTS as readonly string[]).includes(value);
}

/** 이 기기에 적어 둔 디스플레이 서체. 없거나 모르는 값이면 기본(Gamja Flower). */
export function readDisplayFont(storage: Pick<Storage, 'getItem'> | null = safeLocalStorage()): DisplayFont {
  try {
    const value = storage?.getItem(DISPLAY_FONT_KEY);
    return isDisplayFont(value) ? value : DEFAULT_DISPLAY_FONT;
  } catch {
    return DEFAULT_DISPLAY_FONT;
  }
}

/** <html data-display-font>를 맞추고(tokens.css가 --font-display를 바꿔요) 이 기기에 적어 둬요. 서체 CSS는 따로 붙여요(attachFontStylesheets). */
export function applyDisplayFont(font: DisplayFont, doc: Document = document): void {
  doc.documentElement.dataset.displayFont = font;
  try {
    window.localStorage.setItem(DISPLAY_FONT_KEY, font);
  } catch {
    /* 못 적으면 다음 방문 첫 화면은 설정에서 읽은 값으로 바뀌어요 */
  }
}

/**
 * 사용자가 서체를 바꿨을 때: 새 서체 CSS를 바로 붙이고 안 쓰는 디스플레이 서체 CSS는 떼요(서체는 고른 것 하나만 받아요).
 * 첫 화면 때 붙이는 것(scheduleFontStylesheets)과 달리 기다리지 않아요 — 방금 누른 선택이 바로 보여야 해요.
 */
export function switchDisplayFont(font: DisplayFont, doc: Document = document): void {
  const keep = fontStylesheets(font);
  const display = Object.values(DISPLAY_SHEETS).filter((href): href is string => href !== null);
  for (const link of doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
    const href = link.getAttribute('href') ?? '';
    if (display.includes(href) && !keep.includes(href)) link.remove();
  }
  applyDisplayFont(font, doc);
  attachFontStylesheets(doc, font);
}

/**
 * 설정의 서체 고르기 화면에서만: 모든 디스플레이 서체 CSS를 붙여 각 서체로 미리보기를 그려요(글자 조각은 미리보기에 쓰는 글자 것만 받아요).
 * 돌려주는 함수(화면을 떠날 때): 지금 고른 서체 말고는 다시 떼요.
 */
export function attachAllDisplayFonts(doc: Document = document): () => void {
  for (const href of Object.values(DISPLAY_SHEETS)) if (href) attachSheet(doc, href);
  return () => {
    const keep = fontStylesheets(isDisplayFont(doc.documentElement.dataset.displayFont) ? doc.documentElement.dataset.displayFont : DEFAULT_DISPLAY_FONT);
    for (const link of doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')) {
      const href = link.getAttribute('href') ?? '';
      if (Object.values(DISPLAY_SHEETS).includes(href) && !keep.includes(href)) link.remove();
    }
  };
}

function attachSheet(doc: Document, href: string): HTMLLinkElement | null {
  const exists = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((link) => link.getAttribute('href') === href);
  if (exists) return null;
  const link = doc.createElement('link');
  link.rel = 'stylesheet';
  link.href = href;
  doc.head.appendChild(link);
  return link;
}

/** 지금 받아야 할 서체 CSS 목록 */
export function fontStylesheets(font: DisplayFont = readDisplayFont()): string[] {
  const display = DISPLAY_SHEETS[font];
  return display ? [BODY_SHEET, display] : [BODY_SHEET];
}

/** 첫 방문이라도 window load 뒤 이만큼 지나면 붙여요. */
const MAX_DEFER_AFTER_LOAD_MS = 2500;

/** 이 브라우저에서 서체 CSS를 받아 본 적이 있는지(= HTTP 캐시에 있을 가능성이 높아요) 적어 두는 키 */
export const FONTS_SEEN_KEY = 'ttotteona:fonts';

function markFontsSeen(): void {
  try {
    window.localStorage.setItem(FONTS_SEEN_KEY, '1');
  } catch {
    /* 못 적으면 다음에도 첫 방문처럼 해요 */
  }
}

/** 전에 서체 CSS를 다 받아 본 브라우저인지. boot.ts가 이때만 서체 CSS를 미리 받아요(캐시에서 오면 바로 붙여요). */
export function fontsSeenBefore(storage: Pick<Storage, 'getItem'> | null = safeLocalStorage()): boolean {
  try {
    return storage?.getItem(FONTS_SEEN_KEY) === '1';
  } catch {
    return false;
  }
}

function safeLocalStorage(): Storage | null {
  try {
    return window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 서체 CSS를 붙여요. 이미 붙어 있으면 아무것도 하지 않아요.
 * 다 받으면 "받아 본 적 있음"을 적어 둬요(다음 방문은 첫 화면과 같이 붙여요).
 */
export function attachFontStylesheets(doc: Document = document, font: DisplayFont = readDisplayFont()): void {
  const sheets = fontStylesheets(font);
  for (const href of sheets) {
    const exists = [...doc.querySelectorAll<HTMLLinkElement>('link[rel="stylesheet"]')].some((link) => link.getAttribute('href') === href);
    if (exists) continue;
    const link = doc.createElement('link');
    link.rel = 'stylesheet';
    link.href = href;
    if (href === sheets[sheets.length - 1]) link.addEventListener('load', markFontsSeen, { once: true });
    doc.head.appendChild(link);
  }
}

type TimingLike = Pick<PerformanceResourceTiming, 'transferSize' | 'decodedBodySize'> & { deliveryType?: string };

/** 이번에 이미 받은 서체 CSS가 HTTP 캐시에서 왔는지(= 서체 파일도 캐시에 있을 가능성이 높은 재방문). 아직 안 받았으면 false. */
export function fontsLikelyCached(entriesFor: (url: string) => readonly TimingLike[] = defaultEntries): boolean {
  return fontStylesheets().every((href) => {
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
 * 서체를 언제 붙일지 정해요. 첫 화면이 DOM에 들어간 뒤(App의 useLayoutEffect)에 불러요.
 * - 첫 화면에 우선순위 사진이 없으면: 바로 붙여요.
 *   글자가 주인공인 화면(계획·통계 등)은 기다리게 하면 LCP가 서체 다운로드(300KB 안팎)만큼 늦어져요. 서체가 늦게 와서
 *   글꼴이 바뀌어도 줄바꿈이 거의 안 바뀌게, 받기 전 기본 서체의 한글 폭을 Pretendard에 맞춰 둬요
 *   (index.html의 'Pretendard Fallback', tokens.css의 서체 목록).
 * - 첫 화면에 우선순위 사진(fetchpriority=high, LCP 후보)이 있으면: 그 사진을 칠한 뒤에 붙여요. 이미 받은 사진(boot.ts가
 *   미리 받음)이라도 칠할 때까지 기다려요 — 서체 파일(300KB 안팎)이 첫 화면 칠하기·사진과 대역폭을 다투지 않게 해요.
 *   그동안 글자는 기본 서체로 보여요(font-display: swap). 늦어도 load 뒤 2.5초에는 붙여요.
 *   단, 재방문이라 boot.ts가 미리 받은 서체 CSS가 HTTP 캐시에서 왔으면(fontsLikelyCached) 바로 붙여요.
 * 돌려주는 함수: 정리할 때 아직 안 붙였으면 지금 붙여요.
 */
export function scheduleFontStylesheets(doc: Document = document): () => void {
  const hasPriorityImage = doc.querySelector('img[fetchpriority="high"]') !== null;
  if (!hasPriorityImage || fontsLikelyCached()) {
    attachFontStylesheets(doc);
    return () => undefined;
  }
  return afterPriorityImages(() => attachFontStylesheets(doc), { capMs: MAX_DEFER_AFTER_LOAD_MS, doc });
}
