/**
 * 앱 코드보다 먼저 도는 아주 작은 스크립트 (index.html의 `<script type="module" async>`).
 *
 * 첫 화면은 "HTML → 앱 코드(약 170KB) → 화면 코드 → 사진" 순서로 받아서 LCP가 늦었어요. 여기서 두 가지를 앞당겨요.
 * 1. 이번 주소의 화면 코드(JS·CSS): 빌드가 index.html에 적어 둔 표(`<meta name="route-assets">`, vite.config.ts)를 보고
 *    `<link rel=modulepreload>`·`<link rel=stylesheet>`를 붙여요. 앱 코드와 같이 받아져서 왕복 한 번이 줄어요.
 *    다른 주소의 화면 코드는 받지 않아요.
 * 2. 첫 화면 사진(LCP): 지난번 이 주소의 우선순위 사진(./lcpHint.ts)을 높은 우선순위로 받기 시작해요.
 * 3. 서체 CSS: 전에 받아 본 브라우저(재방문)만 미리 받아요. 캐시에서 오면 fonts.ts가 첫 화면과 같이 붙여요(서체 깜빡임 없이).
 *    첫 방문은 받지 않아요 — 첫 화면 사진을 칠한 뒤에 fonts.ts가 받아요.
 *
 * 무엇이든 실패하면 조용히 넘어가요 — 앱은 지금까지처럼 스스로 받아요.
 */
import { applyTheme, getSessionTheme } from '../features/profile/themeSession';
import { applyDisplayFont, fontStylesheets, fontsSeenBefore, readDisplayFont } from './fonts';
import { applyTextSize, readTextSize } from './textSize';
import { hintKey, hintsFor, preloadHints } from './lcpHint';
import { ROUTE_FEATURES, featureForPath } from './routeTable';

interface RouteAssets {
  js?: string[];
  css?: string[];
}

const ASSET_URL = /^\/assets\/[\w.-]+\.(js|css)$/;

function routeAssets(): Partial<Record<string, RouteAssets>> {
  try {
    const content = document.querySelector('meta[name="route-assets"]')?.getAttribute('content');
    if (!content) return {};
    const parsed: unknown = JSON.parse(content);
    return parsed && typeof parsed === 'object' ? (parsed as Partial<Record<string, RouteAssets>>) : {};
  } catch {
    return {};
  }
}

function addLink(rel: 'modulepreload' | 'stylesheet', href: string): void {
  if (!ASSET_URL.test(href) || document.querySelector(`link[href="${href}"]`)) return;
  const link = document.createElement('link');
  link.rel = rel;
  link.href = href;
  link.crossOrigin = '';
  document.head.appendChild(link);
}

function preloadStyle(href: string): void {
  const link = document.createElement('link');
  link.rel = 'preload';
  link.as = 'style';
  link.setAttribute('fetchpriority', 'low');
  link.href = href;
  document.head.appendChild(link);
}

try {
  // 화면 테마: 앱 코드가 오기 전에 이번 방문의 선택(없으면 기기 설정)을 <html>에 반영해요 — 틀린 색이 먼저 보이지 않게.
  applyTheme(getSessionTheme());
} catch {
  /* 테마는 앱이 다시 정해요 */
}

try {
  // 디스플레이 서체: 이 기기에 적어 둔 선택(없으면 Gamja Flower)을 <html>에 반영해요 — 첫 화면부터 고른 서체로 그려요.
  applyDisplayFont(readDisplayFont());
} catch {
  /* 기본 서체로 보여요 */
}

try {
  // 글자 크기: 이 기기에 적어 둔 선택을 첫 화면부터 반영해요(보통 크기로 먼저 그렸다가 바뀌지 않게).
  applyTextSize(readTextSize());
} catch {
  /* 보통 크기로 보여요 */
}

try {
  // 원본(해시 라우팅) 주소 `/#/plan?trip=…`는 main.tsx가 같은 경로로 바꿔요. 여기서도 그 경로로 봐요.
  const legacy = window.location.hash.startsWith('#/') ? new URL(window.location.hash.slice(1), window.location.origin) : null;
  const pathname = legacy?.pathname ?? window.location.pathname;
  const search = legacy?.search ?? window.location.search;
  const feature = featureForPath(pathname);
  if (feature && ROUTE_FEATURES.includes(feature)) {
    const assets = routeAssets()[feature];
    assets?.css?.forEach((href) => addLink('stylesheet', href));
    assets?.js?.forEach((href) => addLink('modulepreload', href));
  }
  preloadHints(hintsFor(hintKey(pathname, search)));
  if (fontsSeenBefore()) fontStylesheets().forEach(preloadStyle);
} catch {
  /* 미리 받기는 덤이에요 */
}
