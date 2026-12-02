/**
 * 앱 안 로그인 (웹 쪽). 브라우저에서는 쓰지 않고 웹 방식(페이지 이동)으로 로그인해요.
 *
 * 연결 메시지 v1 (docs/PLATFORMS.md §3, 추가만):
 * - 웹→앱 'auth.openExternal_v1' { id, url }
 *     웹이 signInWithOAuth(skipBrowserRedirect, redirectTo=앱 authRedirect)로 만든 주소를 앱이 시스템 인증 창으로 열어요.
 *     앱은 https·Supabase host·/auth/v1/authorize·redirect_to=authRedirect를 확인하고 한 번에 1건만 열어요.
 *     성공하면 앱이 WebView를 https://<웹>/auth?code=…&from=app 으로 옮기고(웹 SDK가 PKCE로 세션 교환),
 *     그 전에 { ok: true }를 보낼 수도 있어요. 실패는 { ok: false, reason: 'cancel'|'error'|'busy'|'invalid' }.
 * - 웹→앱 'auth.appleNative_v1' { id, hashedNonce, withCode? }  (iOS만)
 *     앱이 Apple 로그인 창을 띄우고 { ok: true, kind: 'apple', idToken, givenName?, familyName?, authorizationCode? }로 답해요.
 *     웹이 원래 nonce로 signInWithIdToken을 불러요.
 *     withCode: true(선택 칸, 2026-12-02 추가)면 앱이 Apple authorizationCode도 담아요. 회원탈퇴 때 서버가 Apple 연결을 끊는 데 써요.
 *     이 칸을 아는 앱은 기능 목록에 'auth.appleCode_v1'을 알려요(모르는 옛 앱은 code 없이 답해요).
 * - 앱→웹 'auth.result_v1' { id, ok, ... }  (window.TripDiaryBridge.receive)
 */
import type { AuthProvider } from '@/data/supabase/authState';
import { type BridgeFailureReason, type NativeAppInfo, sendBridgeRequest } from './bridge';

export const OPEN_EXTERNAL = 'auth.openExternal_v1';
export const APPLE_NATIVE = 'auth.appleNative_v1';
export const AUTH_RESULT = 'auth.result_v1';
/** 기능 이름만 있는 표시: 앱이 auth.appleNative_v1 요청의 withCode를 알아요 (메시지 이름은 아니에요) */
export const APPLE_CODE = 'auth.appleCode_v1';

/** 시스템 인증 창은 사용자가 계정을 고르고 동의하는 동안 열려 있어요. 앱이 닫힘을 알려 주니 넉넉히 둬요. */
const EXTERNAL_TIMEOUT_MS = 10 * 60 * 1000;
const APPLE_TIMEOUT_MS = 5 * 60 * 1000;

const ALL_PROVIDERS: readonly AuthProvider[] = ['kakao', 'google', 'apple'];

/** 이 기기에서 보여 줄 로그인 방법. 안드로이드 앱은 Apple을 숨겨요(소유자 결정 2026-11-30). */
export function providersFor(app: NativeAppInfo | null): AuthProvider[] {
  if (app?.platform === 'android') return ALL_PROVIDERS.filter((provider) => provider !== 'apple');
  return [...ALL_PROVIDERS];
}

/**
 * 로그인 경로:
 * - web-redirect: 브라우저(또는 연결 기능이 없는 옛 앱)에서 Supabase 로그인 주소로 페이지 이동
 * - app-external: 앱이 시스템 인증 창으로 열고 tripdiary://auth 로 돌아와요
 * - app-apple-native: iOS 앱의 Apple 로그인 창 → signInWithIdToken
 */
export type SignInRoute = 'web-redirect' | 'app-external' | 'app-apple-native';

export function signInRoute(provider: AuthProvider, app: NativeAppInfo | null): SignInRoute {
  if (!app) return 'web-redirect';
  if (provider === 'apple' && app.platform === 'ios' && app.capabilities.includes(APPLE_NATIVE)) return 'app-apple-native';
  if (app.capabilities.includes(OPEN_EXTERNAL)) return 'app-external';
  return 'web-redirect';
}

/**
 * 회원탈퇴 전에 Apple로 한 번 더 확인하는 경로 (Apple 연결 끊기용 값 받기):
 * - app-apple-native: iOS 앱이 Apple 로그인 창에서 authorizationCode를 돌려줘요(기능 auth.appleCode_v1이 있을 때만)
 * - app-external: 앱이 시스템 인증 창으로 Supabase Apple 로그인을 열어요(옛 iOS 앱·안드로이드 앱)
 * - web-redirect: 브라우저에서 Supabase Apple 로그인으로 페이지 이동
 * 뒤의 둘은 다시 로그인한 세션의 provider_refresh_token을 써요.
 */
export function appleConfirmRoute(app: NativeAppInfo | null): SignInRoute {
  if (!app) return 'web-redirect';
  if (app.platform === 'ios' && app.capabilities.includes(APPLE_NATIVE) && app.capabilities.includes(APPLE_CODE)) return 'app-apple-native';
  if (app.capabilities.includes(OPEN_EXTERNAL)) return 'app-external';
  return 'web-redirect';
}

/** PKCE 확인 값(code_challenge)이 있고 방식이 S256인지. supabase-js는 's256'(소문자)로 보내요. 값이 두 번 있으면 거절해요. */
function hasPkceS256(params: URLSearchParams): boolean {
  const challenges = params.getAll('code_challenge');
  const methods = params.getAll('code_challenge_method');
  if (challenges.length !== 1 || methods.length !== 1) return false;
  return challenges[0] !== '' && methods[0]?.toLowerCase() === 's256';
}

/**
 * 앱에 넘길 로그인 주소가 맞는지: 우리 Supabase의 /auth/v1/authorize, 아는 제공자, 앱 복귀 주소로 돌아옴, PKCE(S256).
 * 앱(mobile/)도 같은 규칙으로 다시 확인해요.
 */
export function isAuthorizeUrl(raw: string, supabaseUrl: string, redirectTo: string): boolean {
  try {
    const url = new URL(raw);
    const base = new URL(supabaseUrl);
    if (url.protocol !== 'https:' || url.host !== base.host) return false;
    if (url.pathname !== '/auth/v1/authorize') return false;
    if (url.searchParams.get('redirect_to') !== redirectTo) return false;
    if (!hasPkceS256(url.searchParams)) return false;
    const provider = url.searchParams.get('provider');
    return provider !== null && (ALL_PROVIDERS as readonly string[]).includes(provider);
  } catch {
    return false;
  }
}

// ───────────── nonce (Apple) ─────────────

function toHex(bytes: Uint8Array): string {
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** 한 번 쓰는 무작위 값 (32바이트 → 16진수 64자리) */
export function createNonce(): string {
  const bytes = new Uint8Array(32);
  crypto.getRandomValues(bytes);
  return toHex(bytes);
}

/** Apple에는 SHA-256 해시(16진수)를 보내고, Supabase signInWithIdToken에는 원래 값을 보내요. */
export async function sha256Hex(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return toHex(new Uint8Array(digest));
}

// ───────────── 메시지 ─────────────

export type ExternalAuthResult = { ok: true } | { ok: false; reason: BridgeFailureReason };

/** 시스템 인증 창으로 로그인 주소를 열어요. ok면 곧 앱이 이 WebView를 /auth?code=… 로 옮겨요. */
export async function openExternalAuth(url: string): Promise<ExternalAuthResult> {
  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    return { ok: false, reason: 'invalid' };
  }
  if (parsed.protocol !== 'https:') return { ok: false, reason: 'invalid' };
  const result = await sendBridgeRequest({
    type: OPEN_EXTERNAL,
    payload: { url: parsed.href },
    responseType: AUTH_RESULT,
    parse: () => true,
    timeoutMs: EXTERNAL_TIMEOUT_MS,
  });
  return result.ok ? { ok: true } : result;
}

export interface AppleCredential {
  idToken: string;
  /** Apple은 처음 로그인할 때만 이름을 줘요 */
  givenName?: string;
  familyName?: string;
  /** withCode로 요청했고 앱이 알 때만 와요. 5분 동안 한 번만 쓸 수 있어요. 서버(/api/apple-revoke)에만 넘겨요. */
  authorizationCode?: string;
}

export type AppleSignInResult = { ok: true; credential: AppleCredential } | { ok: false; reason: BridgeFailureReason };

const JWT_RE = /^[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+\.[A-Za-z0-9_-]+$/;
const MAX_TOKEN_CHARS = 16 * 1024;
/** Apple authorizationCode: 공백 없는 출력 가능한 ASCII (서버 parseProof와 같은 규칙) */
const AUTH_CODE_RE = /^[\x21-\x7e]{8,4096}$/;

function cleanName(value: unknown): string | undefined {
  if (typeof value !== 'string') return undefined;
  // eslint-disable-next-line no-control-regex
  const text = value.replace(/[\u0000-\u001f\u007f\u200b-\u200f\u202a-\u202e\u2066-\u2069]/g, '').trim().slice(0, 100);
  return text || undefined;
}

function parseAppleCredential(message: Record<string, unknown>): AppleCredential | null {
  if (message.kind !== undefined && message.kind !== 'apple') return null;
  const { idToken } = message;
  if (typeof idToken !== 'string' || idToken.length > MAX_TOKEN_CHARS || !JWT_RE.test(idToken)) return null;
  const credential: AppleCredential = { idToken };
  const givenName = cleanName(message.givenName);
  const familyName = cleanName(message.familyName);
  if (givenName) credential.givenName = givenName;
  if (familyName) credential.familyName = familyName;
  const { authorizationCode } = message;
  if (typeof authorizationCode === 'string' && AUTH_CODE_RE.test(authorizationCode)) credential.authorizationCode = authorizationCode;
  return credential;
}

/** iOS 앱의 Apple 로그인 창. hashedNonce는 sha256Hex(createNonce())예요. withCode면 authorizationCode도 달라고 해요. */
export async function appleNativeSignIn(hashedNonce: string, options: { withCode?: boolean } = {}): Promise<AppleSignInResult> {
  if (!/^[0-9a-f]{64}$/.test(hashedNonce)) return { ok: false, reason: 'invalid' };
  const result = await sendBridgeRequest({
    type: APPLE_NATIVE,
    payload: options.withCode ? { hashedNonce, withCode: true } : { hashedNonce },
    responseType: AUTH_RESULT,
    parse: parseAppleCredential,
    timeoutMs: APPLE_TIMEOUT_MS,
  });
  return result.ok ? { ok: true, credential: result.value } : result;
}
