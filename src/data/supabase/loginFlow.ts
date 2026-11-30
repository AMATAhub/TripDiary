/**
 * 로그인 흐름 도우미 (SDK 없이, 이 기기의 localStorage만).
 * - 돌아갈 경로: 로그인을 시작한 화면을 기억했다가 세션이 생기면 한 번 꺼내 그 화면으로 돌려보내요.
 *   외부 제공자 화면을 거쳐 같은 탭(또는 앱 WebView)이 /auth 로 돌아오니 sessionStorage 대신 localStorage에 30분만 둬요.
 *   같은 사이트의 경로만 받아요(열린 리디렉션 방지).
 * - 첫 실행 로그인 화면의 "나중에 할게요": 이 기기에 남겨 다시 띄우지 않아요.
 */
import { getNow } from '@/platform/clock';
import type { AuthStatus } from './authState';

export const LOGIN_RETURN_KEY = 'ttotteona:login-return';
export const LOGIN_LATER_KEY = 'ttotteona:login-later';

const RETURN_TTL_MS = 30 * 60 * 1000;
/** 저장 뒤 시계가 조금 뒤로 가는 것(기기 시각 맞추기)은 봐줘요 */
const CLOCK_SKEW_MS = 60 * 1000;
const MAX_PATH_CHARS = 512;
/**
 * 경로만 해석하려고 쓰는 가짜 기준 주소. 요청하지 않아요.
 * (x.invalid 같은 예약 이름도 되지만, 코드 속 주소 host를 허용 목록과 맞추는 검사(tests/unit/security/staticScan.test.ts)에
 * 이미 있는 host라 이것을 써요. http·https 모두 같은 규칙으로 정리돼요.)
 */
const CHECK_ORIGIN = 'http://127.0.0.1';

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 같은 사이트의 경로만 돌려줘요(정리한 모양). 아니면 null.
 * '/'로 시작해야 하고, '//'·'/\'(다른 사이트로 읽힘), 역슬래시, 공백·제어 문자, 로그인 화면(/auth) 자신은 거절해요.
 * URL로 정리한 뒤(., .., %2e를 풀어요) 같은 origin인지 보고, 정리한 경로가 다시 '//'로 시작하거나 역슬래시가 있으면 거절해요
 * (예: '/.//evil.com', '/%2e//evil.com', '/a/..//evil.com'은 정리하면 '//evil.com'이 돼요).
 */
export function sanitizeReturnPath(raw: unknown): string | null {
  if (typeof raw !== 'string' || raw.length === 0 || raw.length > MAX_PATH_CHARS) return null;
  if (!raw.startsWith('/') || raw.startsWith('//')) return null;
  if (raw.includes('\\')) return null;
  // eslint-disable-next-line no-control-regex
  if (/[\s\u0000-\u001f\u007f]/.test(raw)) return null;
  let url: URL;
  try {
    url = new URL(raw, CHECK_ORIGIN);
  } catch {
    return null;
  }
  if (url.origin !== CHECK_ORIGIN) return null;
  if (url.pathname.startsWith('//') || url.pathname.includes('\\')) return null;
  if (url.pathname === '/auth' || url.pathname.startsWith('/auth/')) return null;
  return `${url.pathname}${url.search}${url.hash}`;
}

/** 로그인을 시작한 경로를 기억해요. 안전하지 않은 경로면 저장하지 않고(예전 값도 지워요) false. */
export function saveReturnPath(path: string, now: Date = getNow()): boolean {
  const store = storage();
  const clean = sanitizeReturnPath(path);
  try {
    if (!clean) {
      store?.removeItem(LOGIN_RETURN_KEY);
      return false;
    }
    if (!store) return false;
    store.setItem(LOGIN_RETURN_KEY, JSON.stringify({ path: clean, at: now.getTime() }));
    return true;
  } catch {
    return false;
  }
}

/** 기억한 경로를 한 번 꺼내고 지워요. 없거나 30분이 지났거나 안전하지 않으면 null. */
export function consumeReturnPath(now: Date = getNow()): string | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(LOGIN_RETURN_KEY);
  } catch {
    return null;
  }
  try {
    store.removeItem(LOGIN_RETURN_KEY);
  } catch {
    /* 지우지 못해도 30분 뒤에는 버려요 */
  }
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as { path?: unknown; at?: unknown };
    if (typeof parsed.at !== 'number' || !Number.isFinite(parsed.at)) return null;
    const age = now.getTime() - parsed.at;
    if (age > RETURN_TTL_MS || age < -CLOCK_SKEW_MS) return null;
    return sanitizeReturnPath(parsed.path);
  } catch {
    return null;
  }
}

/** 첫 실행 로그인 화면에서 "나중에 할게요"를 눌렀는지 */
export function isLoginDeferred(): boolean {
  try {
    return storage()?.getItem(LOGIN_LATER_KEY) === '1';
  } catch {
    return false;
  }
}

export function deferLogin(): void {
  try {
    storage()?.setItem(LOGIN_LATER_KEY, '1');
  } catch {
    /* 못 남기면 다음에 한 번 더 보여요 */
  }
}

/**
 * 첫 실행 로그인 화면(/auth?welcome=1)을 보여 줄지.
 * 클라우드 빌드에서 로그아웃 상태로 홈(/)에 들어올 때만이에요. 공유·초대·법률 화면 같은 다른 경로로 들어오면 보여 주지 않아요.
 */
export function shouldOfferLogin(input: { status: AuthStatus; deferred: boolean; pathname: string }): boolean {
  return input.status === 'signed-out' && !input.deferred && input.pathname === '/';
}
