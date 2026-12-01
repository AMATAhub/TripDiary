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
  /** 로그인 화면(구글·카카오·Apple, Supabase 로그인 시작)은 앱 WebView에서 열지 않고 안내만 보여요.
   *  새 웹은 연결 메시지(auth.openExternal_v1)로 시스템 인증 창을 열어서, 옛 웹 번들이 직접 이동할 때만 와요. */
  | { action: 'signInNotice' }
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

/** 앱 WebView 안에서 열지 않는 로그인 화면 host (구글 계정, 카카오 로그인, Apple 로그인) */
const SIGN_IN_HOSTS = new Set(['accounts.google.com', 'kauth.kakao.com', 'appleid.apple.com']);

/** 로그인으로 가는 주소인지 (Supabase OAuth 시작 주소, 구글·카카오·Apple 로그인 화면) */
export function isSignInPage(url: URL): boolean {
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return false;
  const host = url.hostname.toLowerCase();
  if (SIGN_IN_HOSTS.has(host)) return true;
  return host.endsWith('.supabase.co') && url.pathname.startsWith('/auth/v1/authorize');
}

/** blob: 주소가 앱 웹에서 만든 것인지 (blob:https://<앱 host>/<id>) */
function isAppBlob(raw: string, appHost: string): boolean {
  const inner = parse(raw.slice('blob:'.length));
  return !!inner && inner.protocol === 'https:' && inner.host.toLowerCase() === appHost.toLowerCase();
}

export function decideNavigation(request: NavigationRequest): NavigationDecision {
  const url = parse(request.url);
  if (!url) return { action: 'block' };
  const scheme = url.protocol.toLowerCase();
  const inFrame = request.isTopFrame === false && !request.newWindow;

  if (INLINE_SCHEMES.has(scheme)) {
    // iframe 안은 웹이 정한 대로 둬요(about:srcdoc, 지도 타일 blob 등)
    if (inFrame) return { action: 'allow' };
    // 새 창으로는 열 곳이 없어요(시스템 브라우저도 blob·data를 못 받아요)
    if (request.newWindow) return { action: 'block' };
    // 맨 위 화면은 빈 화면과 앱 웹이 만든 blob만 열어요. data:나 남이 만든 blob:로 화면을 바꿔치기하지 못하게요.
    if (scheme === 'about:') return url.href === 'about:blank' ? { action: 'allow' } : { action: 'block' };
    if (scheme === 'blob:') return isAppBlob(request.url, request.appHost) ? { action: 'allow' } : { action: 'block' };
    return { action: 'block' };
  }

  if (SYSTEM_SCHEMES.has(scheme)) {
    // iframe이 스스로 전화·메일 앱을 열지는 못하게 해요
    if (inFrame) return { action: 'block' };
    return { action: 'openSystem', url: request.url };
  }

  if (scheme !== 'https:' && scheme !== 'http:') return { action: 'block' };

  // 로그인 화면: 맨 위 화면·새 창이면 안내, iframe이면 조용히 막아요(사용자가 누른 게 아니라서)
  if (isSignInPage(url)) return inFrame ? { action: 'block' } : { action: 'signInNotice' };

  // iframe 안의 이동(지도·영상 삽입 등)은 웹이 정한 대로 둬요
  if (inFrame) return { action: 'allow' };

  const sameHost = scheme === 'https:' && url.host.toLowerCase() === request.appHost.toLowerCase();
  if (sameHost) return request.newWindow ? { action: 'loadInApp', url: url.href } : { action: 'allow' };

  return { action: 'openBrowser', url: url.href };
}

export type TopFrameGate =
  /** 앱이 열어도 되는 맨 위 화면이에요 */
  | { stop: false }
  /** 멈추고 마지막 앱 화면으로 되돌려요. external이 있으면 그 규칙대로 바깥에서 열어요. */
  | { stop: true; external: Extract<NavigationDecision, { action: 'openBrowser' | 'openSystem' | 'signInNotice' }> | null };

/**
 * 두 번째 문: 이미 시작된 맨 위 화면 이동을 다시 봐요(onLoadStart·onNavigationStateChange에서 불러요).
 * Android는 onShouldStartLoadWithRequest의 JS 답이 250ms 안에 오지 않으면 그냥 열어 버려서
 * 첫 번째 문(decideNavigation)을 지나친 이동이 생길 수 있어요.
 * alreadyHandled: 첫 번째 문이 늦게라도 이 주소를 바깥에서 열었거나 안내를 띄웠으면 true (두 번 열지 않아요).
 */
export function gateTopFrame(request: { url: string; appHost: string; alreadyHandled: boolean }): TopFrameGate {
  // 주소가 아직 없는 첫 상태는 그냥 둬요
  if (!request.url) return { stop: false };
  const decision = decideNavigation({ url: request.url, appHost: request.appHost, isTopFrame: true });
  if (decision.action === 'allow') return { stop: false };
  if (request.alreadyHandled) return { stop: true, external: null };
  if (decision.action === 'openBrowser' || decision.action === 'openSystem' || decision.action === 'signInNotice') {
    return { stop: true, external: decision };
  }
  return { stop: true, external: null };
}
