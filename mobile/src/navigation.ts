/**
 * WebView 안에서 일어나는 이동을 어디서 열지 정하는 규칙이에요. React Native에 기대지 않는 순수 함수라
 * `npm test`(node --experimental-strip-types --test)로 표 테스트를 돌려요(tests/navigation.test.ts).
 * 이 파일은 다른 앱 파일을 불러오지 않아요(node가 확장자 없는 경로를 찾지 못해서예요).
 */

export type NavigationRequest = {
  /** 열려는 주소 */
  url: string;
  /** 앱이 띄운 웹 주소의 host (예: tripdiary-ashy.vercel.app) */
  appHost: string;
  /** iOS만 알려 줘요. false면 iframe 안의 이동이에요. Android는 값이 없어서 맨 위 화면으로 봐요. */
  isTopFrame?: boolean;
  /** target=_blank 링크나 window.open으로 새 창을 열려는 경우 */
  newWindow?: boolean;
};

export type NavigationDecision =
  /** WebView가 그대로 열어요 */
  | { action: 'allow' }
  /** 새 창 요청이지만 같은 웹이라 지금 WebView에서 열어요(저장소가 갈라지지 않게) */
  | { action: 'loadInApp'; url: string }
  /** 다른 사이트는 시스템 브라우저로 열어요 */
  | { action: 'openBrowser'; url: string }
  /** 메일·전화·지도·intent는 시스템에 넘기고, 열지 못해도 조용히 넘어가요 */
  | { action: 'openSystem'; url: string }
  /** 구글 로그인은 앱 WebView에서 막혀서 열지 않고 안내만 보여요 */
  | { action: 'googleNotice' }
  /** 열지 않아요 */
  | { action: 'block' };

const SYSTEM_SCHEMES = new Set(['mailto:', 'tel:', 'geo:', 'intent:']);
const INLINE_SCHEMES = new Set(['about:', 'blob:', 'data:']);

function parse(url: string): URL | null {
  try {
    return new URL(url);
  } catch {
    return null;
  }
}

/** 구글 로그인으로 가는 주소인지 (Supabase OAuth 시작 주소, 구글 계정 화면) */
export function isGoogleSignIn(url: URL): boolean {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase();
  if (host === 'accounts.google.com') return true;
  return host.endsWith('.supabase.co') && url.pathname.startsWith('/auth/v1/authorize');
}

export function decideNavigation(request: NavigationRequest): NavigationDecision {
  const url = parse(request.url);
  if (!url) return { action: 'block' };
  const scheme = url.protocol.toLowerCase();

  if (INLINE_SCHEMES.has(scheme)) {
    // 새 창으로는 열 곳이 없어요(시스템 브라우저도 blob·data를 못 받아요)
    return request.newWindow ? { action: 'block' } : { action: 'allow' };
  }

  if (SYSTEM_SCHEMES.has(scheme)) {
    // iframe이 스스로 전화·메일 앱을 열지는 못하게 해요
    if (request.isTopFrame === false && !request.newWindow) return { action: 'block' };
    return { action: 'openSystem', url: request.url };
  }

  if (scheme !== 'https:' && scheme !== 'http:') return { action: 'block' };

  if (isGoogleSignIn(url)) return { action: 'googleNotice' };

  // iframe 안의 이동(지도·영상 삽입 등)은 웹이 정한 대로 둬요
  if (request.isTopFrame === false && !request.newWindow) return { action: 'allow' };

  const sameHost = scheme === 'https:' && url.host.toLowerCase() === request.appHost.toLowerCase();
  if (sameHost) return request.newWindow ? { action: 'loadInApp', url: url.href } : { action: 'allow' };

  return { action: 'openBrowser', url: url.href };
}
