/**
 * "인터넷 없이 열기"의 규칙 (docs/design/offline.md). 서비스 워커(./worker.ts)와 화면(./index.ts)이 같이 읽어요.
 * 이 파일은 아무것도 import하지 않아요(워커는 앱 코드와 따로, 혼자 도는 파일로 묶여요).
 *
 * 워커가 담는 것은 화면 틀(index.html 한 장)과 우리 주소의 정적 파일(코드·글꼴·그림)뿐이에요.
 * 여행 기록·사진은 원래대로 IndexedDB에 있고, 서버 응답·로그인 주소·다른 사이트는 워커가 아예 건드리지 않아요.
 */

export const CACHE_PREFIX = 'tripdiary-offline-';
/** 배포 하나의 HTML과 코드 한 벌. 뒤에 빌드 id가 붙어요 */
export const BUILD_CACHE_PREFIX = `${CACHE_PREFIX}build-`;
/** 쓰면서 담는 글꼴·그림 */
export const STATIC_CACHE = `${CACHE_PREFIX}static-v1`;
export const STATIC_MAX_ENTRIES = 300;

/** 어느 화면을 열든 HTML은 이 한 장이에요 (주소의 토큰·검색어가 캐시 이름으로 남지 않아요) */
export const SHELL_URL = '/index.html';
export const WORKER_URL = '/sw.js';

/** 연결은 됐는데 답이 없을 때 저장된 화면을 여는 시간 */
export const PAGE_TIMEOUT_MS = 3_000;

/** 화면 → 워커: 이미 받아 둔 글꼴·그림 주소를 알려 줘요 (워커가 켜지기 전에 받은 것도 담게) */
export const KEEP_MESSAGE = 'offline:keep';

/**
 * - page: 화면 이동. 인터넷 먼저, 안 되면 저장된 HTML
 * - asset: 빌드 파일(이름에 해시). 저장된 것 먼저
 * - frozen: 글꼴·지도 모양(바뀌지 않는 파일). 저장된 것 먼저, 처음 쓸 때 담아요
 * - picture: 도시 사진·배경. 저장된 것을 보여 주고 뒤에서 새로 받아요
 * - null: 워커가 건드리지 않아요
 */
export type RequestKind = 'page' | 'asset' | 'frozen' | 'picture';

export interface RequestFacts {
  url: string;
  method: string;
  /** Request.mode ('navigate'면 화면 이동) */
  mode: string;
}

/** 로그인·초대는 늘 서버와 이야기해요 */
const SERVER_PAGES = ['/auth', '/join', '/api'];
/** 로그인 복귀 값이 붙은 주소는 어떤 화면이든 지나가게 둬요 */
const SECRET_PARAMS = ['code', 'error', 'error_code', 'access_token', 'refresh_token', 'token', 'token_hash'];

export function requestKind(facts: RequestFacts, origin: string): RequestKind | null {
  if (facts.method !== 'GET') return null;
  let url: URL;
  try {
    url = new URL(facts.url);
  } catch {
    return null;
  }
  if (url.origin !== origin) return null;
  const path = url.pathname;
  if (facts.mode === 'navigate') {
    if (SERVER_PAGES.some((page) => path === page || path.startsWith(`${page}/`))) return null;
    if (SECRET_PARAMS.some((name) => url.searchParams.has(name))) return null;
    // 파일을 바로 연 것(그림·확인용 HTML)은 화면이 아니에요
    if (/\.[A-Za-z0-9]+$/.test(path)) return null;
    return 'page';
  }
  if (path.startsWith('/assets/')) return 'asset';
  if (path.startsWith('/fonts/') || path.startsWith('/geo/')) return 'frozen';
  if (path.startsWith('/img/') || path.startsWith('/bg/') || path === '/favicon.svg') return 'picture';
  return null;
}

/** 화면이 이미 받아 둔 주소 중 워커가 담을 것만 (글꼴·그림) */
export function keepable(urls: readonly unknown[], origin: string): string[] {
  const kinds: (RequestKind | null)[] = ['frozen', 'picture'];
  return [...new Set(urls.filter((url): url is string => typeof url === 'string' && kinds.includes(requestKind({ url, method: 'GET', mode: 'no-cors' }, origin))))].slice(0, STATIC_MAX_ENTRIES);
}

/** 지워도 되는 빌드 묶음. 지금 것과 바로 앞의 것(아직 열려 있는 옛 탭이 써요)만 남겨요. names는 만든 순서예요. */
export function staleBuildCaches(names: readonly string[], current: string): string[] {
  const builds = names.filter((name) => name.startsWith(BUILD_CACHE_PREFIX) && name !== current);
  return builds.slice(0, -1);
}
