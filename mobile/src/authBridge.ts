/**
 * WebView↔앱 로그인 연결 v1 (앱 쪽 규칙). React Native에 기대지 않는 순수 함수라
 * `npm test`(node --experimental-strip-types --test)로 표 테스트를 돌려요(tests/authBridge.test.ts).
 * 이 파일은 다른 앱 파일을 불러오지 않아요(node가 확장자 없는 경로를 찾지 못해서예요).
 *
 * 웹 쪽 계약은 ../src/platform/native/{bridge,auth}.ts 예요. 이름·모양은 추가만 해요(docs/PLATFORMS.md §3).
 * - 앱이 알려 줌: window.TripDiaryApp = { bridge: 1, platform, capabilities, authRedirect } (앱 host 화면만)
 * - 웹→앱: { type: 'auth.openExternal_v1', id, url } · { type: 'auth.appleNative_v1', id, hashedNonce, withCode? }
 *   withCode: true(선택 칸, 2026-12-02)면 Apple authorizationCode도 답에 담아요(회원탈퇴 때 서버가 Apple 연결을 끊어요).
 *   이 칸을 안다는 표시로 iOS 기능 목록에 'auth.appleCode_v1'을 알려요.
 * - 앱→웹: window.TripDiaryBridge.receive({ type: 'auth.result_v1', id, ok, ... })
 *
 * 이 파일의 URL 확인은 WHATWG URL에 기대지 않아요. React Native의 URL은 정규식 흉내라서(검증·정규화를 하지 않아요)
 * node 테스트와 기기의 결과가 달라질 수 있어서예요.
 * 주고받는 값(로그인 code, idToken)은 어디에도 기록하지 않아요.
 */

export type AppPlatform = 'ios' | 'android';

export const BRIDGE_VERSION = 1;
export const OPEN_EXTERNAL = 'auth.openExternal_v1';
export const APPLE_NATIVE = 'auth.appleNative_v1';
export const AUTH_RESULT = 'auth.result_v1';
/** 기능 이름만 있는 표시: auth.appleNative_v1의 withCode를 알아요(iOS만). 웹 src/platform/native/auth.ts APPLE_CODE와 같아요. */
export const APPLE_CODE = 'auth.appleCode_v1';

/**
 * 로그인 주소를 받을 Supabase 프로젝트 host (ref qseagikryciqrebujcfw, 서울). 공개 값이에요(docs/setup/login-providers.md).
 * 운영 앱·테스트 앱 모두 이 프로젝트를 써요. 프로젝트를 옮기면 여기와 웹 VITE_SUPABASE_URL을 함께 바꿔요.
 * (이 파일은 다른 앱 파일을 불러오지 않아서 설정 값을 여기에 둬요.)
 */
export const SUPABASE_PROJECT_HOST = 'qseagikryciqrebujcfw.supabase.co';

/** 운영 앱·테스트 앱의 scheme과 로그인 복귀 주소 (웹 NATIVE_AUTH_REDIRECTS와 같아요) */
export const PROD_SCHEME = 'tripdiary';
export const TEST_SCHEME = 'tripdiary-test';
export const AUTH_REDIRECTS = { prod: `${PROD_SCHEME}://auth`, test: `${TEST_SCHEME}://auth` } as const;

const PROVIDERS = ['kakao', 'google', 'apple'] as const;
export type AuthProvider = (typeof PROVIDERS)[number];

/** 웹 bridge.ts의 MAX_MESSAGE_CHARS와 같아요 */
const MAX_MESSAGE_CHARS = 64 * 1024;
const MAX_URL_CHARS = 8 * 1024;
const ID_RE = /^[A-Za-z0-9_-]{1,64}$/;
const HASHED_NONCE_RE = /^[0-9a-f]{64}$/;
/** Apple authorizationCode: 공백 없는 출력 가능한 ASCII (웹·서버와 같은 규칙) */
const AUTH_CODE_RE = /^[\x21-\x7e]{8,4096}$/;
/** 출력 가능한 ASCII만(공백·제어 문자·유니코드 없음) */
const PRINTABLE_ASCII = /^[\x21-\x7e]+$/;
/** https://<host>/auth/v1/authorize?… (조각 없음). host는 SUPABASE_PROJECT_HOST와 같아야 해요(사용자 정보·포트가 붙으면 달라져 거절돼요). */
const AUTHORIZE_RE = /^https:\/\/([^/?#\\]+)\/auth\/v1\/authorize\?([^#]*)$/;
/** Supabase PKCE code는 UUID지만 모양이 바뀌어도 받게 URL에 안전한 글자만 봐요 */
const CODE_RE = /^[A-Za-z0-9._~-]{1,512}$/;
const ERROR_RE = /^[A-Za-z0-9_.-]{1,64}$/;

/**
 * 이 빌드의 로그인 복귀 주소. 앱 설정(Constants.expoConfig)의 scheme 목록에서 정해요.
 * APP_VARIANT=test 빌드는 scheme이 tripdiary-test예요(app.config.ts). 모르면 null(연결 기능을 알리지 않아요).
 */
export function authRedirectForSchemes(schemes: readonly string[]): string | null {
  if (schemes.includes(TEST_SCHEME)) return AUTH_REDIRECTS.test;
  if (schemes.includes(PROD_SCHEME)) return AUTH_REDIRECTS.prod;
  return null;
}

/** 앱이 웹에 알리는 기능. Apple 네이티브 로그인은 iOS만이에요(안드로이드는 Apple 버튼을 숨겨요, 소유자 결정 2026-11-30). */
export function capabilitiesFor(platform: AppPlatform): string[] {
  return platform === 'ios' ? [OPEN_EXTERNAL, APPLE_NATIVE, APPLE_CODE] : [OPEN_EXTERNAL];
}

export type AppInfo = {
  bridge: number;
  platform: AppPlatform;
  capabilities: string[];
  authRedirect: string;
};

/** extraCapabilities: 다른 연결(예: 사진 photoBridge.ts)이 알릴 기능 이름. 로그인 기능 뒤에 붙여요. */
export function appInfoFor(platform: AppPlatform, authRedirect: string, extraCapabilities: readonly string[] = []): AppInfo {
  const capabilities = capabilitiesFor(platform);
  for (const name of extraCapabilities) if (!capabilities.includes(name)) capabilities.push(name);
  return { bridge: BRIDGE_VERSION, platform, capabilities, authRedirect };
}

/** JS 코드 안에 넣을 JSON. U+2028·U+2029도 이스케이프해요(옛 엔진에서 문자열 안 줄바꿈으로 읽혀요). */
export function jsonForScript(value: unknown): string {
  return JSON.stringify(value).replace(/\u2028/g, '\\u2028').replace(/\u2029/g, '\\u2029');
}

/** 페이지가 앱 host의 https 화면일 때만 실행되는 조건식 */
function appPageCondition(appHost: string): string {
  return `location.protocol === 'https:' && location.host === ${jsonForScript(appHost.toLowerCase())}`;
}

/**
 * 문서가 열리기 전에 넣는 코드(injectedJavaScriptBeforeContentLoaded, 메인 프레임만).
 * 앱 host 화면에서만 window.TripDiaryApp을 고정 값으로 정의해요. 두 번 불려도 괜찮아요(이미 있으면 그대로).
 */
export function appInfoScript(info: AppInfo, appHost: string): string {
  const value = `Object.freeze({ bridge: ${jsonForScript(info.bridge)}, platform: ${jsonForScript(info.platform)}, capabilities: Object.freeze(${jsonForScript(info.capabilities)}), authRedirect: ${jsonForScript(info.authRedirect)} })`;
  return [
    '(function () {',
    '  try {',
    `    if (!(${appPageCondition(appHost)})) return;`,
    "    if (Object.prototype.hasOwnProperty.call(window, 'TripDiaryApp')) return;",
    `    Object.defineProperty(window, 'TripDiaryApp', { value: ${value}, configurable: false, enumerable: false, writable: false });`,
    '  } catch (e) {}',
    '})();',
    'true;',
  ].join('\n');
}

/** 웹에 보내는 응답 */
export type AuthReply =
  | { type: typeof AUTH_RESULT; id: string; ok: true; kind?: 'apple'; idToken?: string; givenName?: string; familyName?: string; authorizationCode?: string }
  | { type: typeof AUTH_RESULT; id: string; ok: false; reason: 'cancel' | 'error' | 'busy' | 'invalid' };

export function okReply(id: string): AuthReply {
  return { type: AUTH_RESULT, id, ok: true };
}

export function failReply(id: string, reason: 'cancel' | 'error' | 'busy' | 'invalid'): AuthReply {
  return { type: AUTH_RESULT, id, ok: false, reason };
}

/**
 * Apple 응답. 이름은 처음 로그인할 때만 와요. 빈 값은 빼요.
 * authorizationCode는 웹이 withCode로 달라고 했을 때만(withCode: true) 모양이 맞으면 담아요.
 */
export function appleReply(
  id: string,
  credential: { identityToken: string; givenName?: string | null; familyName?: string | null; authorizationCode?: string | null },
  options: { withCode?: boolean } = {},
): AuthReply {
  const reply: AuthReply = { type: AUTH_RESULT, id, ok: true, kind: 'apple', idToken: credential.identityToken };
  if (typeof credential.givenName === 'string' && credential.givenName.trim()) reply.givenName = credential.givenName;
  if (typeof credential.familyName === 'string' && credential.familyName.trim()) reply.familyName = credential.familyName;
  if (options.withCode && typeof credential.authorizationCode === 'string' && AUTH_CODE_RE.test(credential.authorizationCode)) reply.authorizationCode = credential.authorizationCode;
  return reply;
}

/**
 * injectJavaScript로 보낼 응답 코드. 지금 화면이 앱 host일 때만 받는 곳(TripDiaryBridge.receive)을 불러요.
 * (응답에 idToken·사진 바이트가 들어갈 수 있어서, 그사이 다른 사이트로 옮겨졌으면 건네지 않아요.)
 * 로그인 응답(AuthReply)과 사진 응답(photoBridge.ts PhotoReply)이 같이 써요.
 */
export function replyScript(reply: { type: string; id: string }, appHost: string): string {
  return `(function () { try { if (${appPageCondition(appHost)} && window.TripDiaryBridge && typeof window.TripDiaryBridge.receive === 'function') window.TripDiaryBridge.receive(${jsonForScript(reply)}); } catch (e) {} })(); true;`;
}

/**
 * 메시지를 보낸 화면이 앱 host의 https 화면인지. onMessage의 nativeEvent.url을 줘요.
 * iOS는 보낸 프레임의 주소(WKScriptMessage.frameInfo.request.URL)예요. Android는 보낸 프레임의 origin
 * (WebMessageListener의 sourceOrigin)이고, 그 기능이 없는 옛 WebView에서는 메인 프레임 주소(getUrl)예요.
 * 어느 쪽이든 앱 host가 아니면 받지 않아요.
 */
export function isAppPageUrl(url: unknown, appHost: string): boolean {
  if (typeof url !== 'string' || url.length > MAX_URL_CHARS) return false;
  const match = /^https:\/\/([^/?#\\]+)(?:[/?#]|$)/i.exec(url);
  if (!match) return false;
  const authority = match[1].toLowerCase();
  if (authority.includes('@')) return false;
  return authority === appHost.toLowerCase();
}

export type BridgeMessage =
  | { type: typeof OPEN_EXTERNAL; id: string; url: string }
  /** withCode는 웹이 true로 보냈을 때만 있어요(예전 모양 그대로 두려고) */
  | { type: typeof APPLE_NATIVE; id: string; hashedNonce: string; withCode?: true }
  /** 아는 이름이지만 값이 틀렸어요 → invalid로 답해요 */
  | { type: 'invalid'; id: string };

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * 웹이 보낸 문자열을 읽어요. 모르는 이름·id 없음·읽을 수 없음은 null(답하지 않고 무시해요).
 * Apple은 iOS에서만 받아요. 안드로이드에 오면 invalid로 답해요(기능을 알리지 않았어요).
 */
export function parseBridgeMessage(raw: unknown, platform: AppPlatform): BridgeMessage | null {
  if (typeof raw !== 'string' || raw.length > MAX_MESSAGE_CHARS) return null;
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return null;
  }
  if (!isPlainObject(message)) return null;
  const { type, id } = message;
  if (typeof type !== 'string' || typeof id !== 'string' || !ID_RE.test(id)) return null;
  if (type === OPEN_EXTERNAL) {
    const { url } = message;
    if (typeof url !== 'string' || url.length > MAX_URL_CHARS) return { type: 'invalid', id };
    return { type: OPEN_EXTERNAL, id, url };
  }
  if (type === APPLE_NATIVE) {
    const { hashedNonce } = message;
    if (platform !== 'ios' || typeof hashedNonce !== 'string' || !HASHED_NONCE_RE.test(hashedNonce)) return { type: 'invalid', id };
    return message.withCode === true ? { type: APPLE_NATIVE, id, hashedNonce, withCode: true } : { type: APPLE_NATIVE, id, hashedNonce };
  }
  return null;
}

/** a=1&b=2 → 이름별 값 목록. 읽을 수 없는 % 인코딩이면 null. */
function parseQuery(query: string): Map<string, string[]> | null {
  const params = new Map<string, string[]>();
  if (!query) return params;
  for (const pair of query.split('&')) {
    if (!pair) continue;
    const at = pair.indexOf('=');
    const rawKey = at === -1 ? pair : pair.slice(0, at);
    const rawValue = at === -1 ? '' : pair.slice(at + 1);
    let key: string;
    let value: string;
    try {
      key = decodeURIComponent(rawKey.replace(/\+/g, ' '));
      value = decodeURIComponent(rawValue.replace(/\+/g, ' '));
    } catch {
      return null;
    }
    const list = params.get(key);
    if (list) list.push(value);
    else params.set(key, [value]);
  }
  return params;
}

/** 값이 하나뿐일 때만 돌려줘요(같은 이름이 두 번 있으면 읽는 쪽마다 다를 수 있어서 받지 않아요) */
function single(params: Map<string, string[]>, key: string): string | null | 'duplicate' {
  const list = params.get(key);
  if (!list) return null;
  return list.length === 1 ? list[0] : 'duplicate';
}

/** 복귀 주소가 이 빌드의 authRedirect와 같은지 (뒤에 ?… 가 붙는 것까지는 받아요) */
function isOwnRedirect(value: string, authRedirect: string): boolean {
  return value === authRedirect || value.startsWith(`${authRedirect}?`);
}

/**
 * 시스템 인증 창으로 열어도 되는 로그인 주소인지 (웹 isAuthorizeUrl과 같은 규칙).
 * - https://<SUPABASE_PROJECT_HOST>/auth/v1/authorize (우리 프로젝트만. 다른 *.supabase.co는 거절)
 * - provider: kakao·google·apple (안드로이드는 apple 거절)
 * - redirect_to: 이 빌드의 authRedirect
 * - PKCE: code_challenge가 있고 code_challenge_method가 s256(대소문자 무관). 확인 값은 로그인을 시작한 WebView에만 있어요.
 * 맞으면 제공자, 아니면 null.
 */
export function validateAuthorizeUrl(raw: unknown, authRedirect: string, platform: AppPlatform): AuthProvider | null {
  if (typeof raw !== 'string' || raw.length > MAX_URL_CHARS || !PRINTABLE_ASCII.test(raw)) return null;
  const match = AUTHORIZE_RE.exec(raw);
  if (!match || match[1].toLowerCase() !== SUPABASE_PROJECT_HOST) return null;
  const params = parseQuery(match[2]);
  if (!params) return null;
  const provider = single(params, 'provider');
  const redirectTo = single(params, 'redirect_to');
  if (provider === null || provider === 'duplicate' || redirectTo === null || redirectTo === 'duplicate') return null;
  const challenge = single(params, 'code_challenge');
  const method = single(params, 'code_challenge_method');
  if (challenge === null || challenge === 'duplicate' || challenge === '' || method === null || method === 'duplicate') return null;
  if (method.toLowerCase() !== 's256') return null;
  if (!(PROVIDERS as readonly string[]).includes(provider)) return null;
  if (provider === 'apple' && platform !== 'ios') return null;
  if (!isOwnRedirect(redirectTo, authRedirect)) return null;
  return provider as AuthProvider;
}

export type AuthRedirect =
  | { kind: 'code'; code: string }
  /** 제공자 화면에서 거부, 만료 등. 원문 설명(error_description)은 넘기지 않아요. */
  | { kind: 'error'; error?: string; errorCode?: string };

function cleanError(value: string | null | 'duplicate'): string | undefined {
  return value !== null && value !== 'duplicate' && ERROR_RE.test(value) ? value : undefined;
}

/**
 * 앱으로 돌아온 주소(tripdiary://auth?code=… 또는 ?error=…)를 읽어요. 이 빌드의 복귀 주소가 아니면 null.
 * 오류는 쿼리와 # 뒤를 모두 봐요(웹 readLinkError와 같아요).
 */
export function parseAuthRedirect(raw: unknown, authRedirect: string): AuthRedirect | null {
  if (typeof raw !== 'string' || raw.length > MAX_URL_CHARS || !PRINTABLE_ASCII.test(raw)) return null;
  if (raw.slice(0, authRedirect.length).toLowerCase() !== authRedirect.toLowerCase()) return null;
  const rest = /^\/?(?:\?([^#]*))?(?:#(.*))?$/.exec(raw.slice(authRedirect.length));
  if (!rest) return null;
  const query = parseQuery(rest[1] ?? '');
  const hash = parseQuery(rest[2] ?? '');
  if (!query || !hash) return null;
  const pick = (key: string) => {
    const fromQuery = single(query, key);
    return fromQuery !== null ? fromQuery : single(hash, key);
  };
  const errorRaw = pick('error');
  const errorCodeRaw = pick('error_code');
  if (errorRaw !== null || errorCodeRaw !== null) {
    const error = cleanError(errorRaw);
    const errorCode = cleanError(errorCodeRaw);
    const result: AuthRedirect = { kind: 'error' };
    if (error) result.error = error;
    if (errorCode) result.errorCode = errorCode;
    if (!error && !errorCode) result.error = 'server_error';
    return result;
  }
  const code = single(query, 'code');
  if (code === null || code === 'duplicate' || !CODE_RE.test(code)) return null;
  return { kind: 'code', code };
}

/** 로그인 시작 기록을 믿는 시간. 시스템 인증 창 대기(웹 EXTERNAL_TIMEOUT_MS)와 같은 10분이에요. */
export const AUTH_FLIGHT_TTL_MS = 10 * 60 * 1000;
/**
 * 인증 창이 닫힌 뒤에도 복귀 주소 이벤트를 받는 짧은 시간. Android는 앱으로 돌아오는 순간 인증 창 결과를
 * 'dismiss'로 먼저 주고 복귀 주소 이벤트가 조금 늦게 올 수 있어요.
 */
export const AUTH_LATE_EVENT_MS = 30 * 1000;
/** 기록 뒤 기기 시계가 조금 뒤로 가는 것(시각 맞추기)은 봐줘요 */
const FLIGHT_CLOCK_SKEW_MS = 60 * 1000;

function within(since: number | null | undefined, now: number, limit: number): boolean {
  if (typeof since !== 'number' || !Number.isFinite(since) || !Number.isFinite(now)) return false;
  const age = now - since;
  return age >= -FLIGHT_CLOCK_SKEW_MS && age <= limit;
}

export type AuthRedirectGate = {
  /** session: 이 앱이 연 인증 창이 돌려준 주소 · event: 실행 중 들어온 주소 · initial: 앱을 처음 연 주소(콜드 스타트) */
  source: 'session' | 'event' | 'initial';
  /** 이 앱이 연 시스템 인증 창이 지금 열려 있는지 */
  inFlight: boolean;
  /** 이 실행에서 인증 창이 마지막으로 닫힌 시각(ms) */
  endedAt?: number | null;
  /** 기기에 남긴 로그인 시작 시각(ms, 앱을 다시 켜도 남아요) */
  startedAt?: number | null;
  now: number;
};

/**
 * 복귀 주소(<authRedirect>?code=… / ?error=…)를 받을지.
 * - session: 받아요
 * - event: 인증 창이 열려 있을 때, 또는 닫힌 지 30초 안일 때만
 * - initial: 앱이 이 주소로 처음 열림(인증 중 Android가 앱을 정리한 경우) → 기기에 남긴 시작 시각이 10분 안일 때만
 * 그 밖에는(다른 앱·웹이 보낸 링크) 무시해요. 남이 만든 code를 이 WebView에 넣어 남의 계정으로 로그인시키는 일을 막아요.
 */
export function shouldAcceptAuthRedirect(input: AuthRedirectGate): boolean {
  if (input.source === 'session') return true;
  if (input.source === 'event') return input.inFlight || within(input.endedAt, input.now, AUTH_LATE_EVENT_MS);
  return within(input.startedAt, input.now, AUTH_FLIGHT_TTL_MS);
}

/** WebView에 열 로그인 마무리 화면: https://<앱 host>/auth?code=…&from=app (오류면 error·error_code만) */
export function authPageUrl(appHost: string, result: AuthRedirect): string {
  const params: string[] = [];
  if (result.kind === 'code') {
    params.push(`code=${encodeURIComponent(result.code)}`);
  } else {
    if (result.error) params.push(`error=${encodeURIComponent(result.error)}`);
    if (result.errorCode) params.push(`error_code=${encodeURIComponent(result.errorCode)}`);
  }
  params.push('from=app');
  return `https://${appHost.toLowerCase()}/auth?${params.join('&')}`;
}

/** openAuthSessionAsync 결과 → 웹에 보낼 답과 열 화면 */
export type SessionOutcome = { reply: AuthReply; load: AuthRedirect | null };

export function sessionOutcome(id: string, result: unknown, authRedirect: string): SessionOutcome {
  const bag = isPlainObject(result) ? result : {};
  if (bag.type === 'success') {
    const redirect = parseAuthRedirect(bag.url, authRedirect);
    if (!redirect) return { reply: failReply(id, 'error'), load: null };
    if (redirect.kind === 'code') return { reply: okReply(id), load: redirect };
    // 거부(access_denied 등)도 /auth에서 웹이 문구를 보여 줘요
    return { reply: failReply(id, 'error'), load: redirect };
  }
  if (bag.type === 'cancel' || bag.type === 'dismiss') return { reply: failReply(id, 'cancel'), load: null };
  if (bag.type === 'locked') return { reply: failReply(id, 'busy'), load: null };
  return { reply: failReply(id, 'error'), load: null };
}
