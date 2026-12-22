/**
 * 로그인 상태 저장소와 인증 동작. 외부 계정(카카오·구글·Apple)만 써요 (2026-11-30 소유자 결정, 이메일·비밀번호 없음).
 *
 * - 클라우드가 설정되지 않은 빌드에서는 status가 'disabled'이고, 어떤 네트워크 요청도 하지 않아요.
 * - 동작 함수는 예외를 던지지 않고 `{ ok, message | error }`를 돌려줘요. 오류 문구는 한국어(해요체)로
 *   바꿔서 돌려주고(./authErrors.ts), 서버 원문(error.message)은 화면에 그대로 보여 주지 않아요.
 * - 브라우저 복귀 주소는 `${location.origin}/auth` (BrowserRouter), 앱은 `tripdiary://auth`(앱이 알려 줘요)
 *   — 둘 다 Supabase 대시보드의 Redirect URLs에 등록해요.
 * - 웹·앱 차이(시스템 인증 창, Apple 네이티브)는 src/platform/native/ 뒤에 있어요.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { SupabaseClient } from '@supabase/supabase-js';
import { getNativeApp } from '@/platform/native/bridge';
import { type SignInRoute, appleConfirmRoute, appleNativeSignIn, createNonce, isAuthorizeUrl, openExternalAuth, providersFor, sha256Hex, signInRoute } from '@/platform/native/auth';
import type { NativeAppInfo } from '@/platform/native/bridge';
import { AUTH_STORAGE_KEY, getSupabase, isSupabaseLoaded } from './client';
import { AUTH_PROVIDERS, type AuthProvider, type AuthState, type AuthUser, type SessionUserLike, getAuthState, setAuthState, subscribeAuth, toAuthUser } from './authState';
import { type AuthErrorInput, authErrorMessage, isCancelError } from './authErrors';
import { authRedirectUrl, getCloudConfig, isCloudConfigured } from './config';
import { consumeReturnPath, saveReturnPath } from './loginFlow';
import { type AppleRevokeOutcome, type AppleRevokeProof, appleSessionTag, clearAppleConfirm, fetchAppleRevokeConfigured, markAppleConfirm, readAppleConfirm, requestAppleRevoke } from './appleRevoke';

export type { AccountProvider, AuthProvider, AuthState, AuthStatus, AuthUser } from './authState';
export { AUTH_PROVIDERS, PROVIDER_LABELS, getAuthState, hasAppleLogin, subscribeAuth } from './authState';
export type { AppleRevokeOutcome } from './appleRevoke';
export { consumeReturnPath, deferLogin, isLoginDeferred, sanitizeReturnPath, saveReturnPath, shouldOfferLogin } from './loginFlow';

/**
 * 성공: redirecting이 true면 곧 이 페이지를 떠나요(제공자 화면으로 이동, 또는 앱이 /auth?code= 로 옮김) — 화면은 기다림 상태를 유지해요.
 * 실패: cancelled가 true면 사용자가 스스로 멈춘 것이라 오류 대신 차분한 안내로 보여 줘요.
 */
export type AuthResult = { ok: true; message: string; redirecting?: boolean } | { ok: false; error: string; cancelled?: boolean };

const setState = setAuthState;

function toUser(session: { user?: SessionUserLike | null } | null | undefined) {
  return toAuthUser(session?.user);
}

function isOffline(): boolean {
  return typeof navigator !== 'undefined' && navigator.onLine === false;
}

/** SDK는 접속 표가 이만큼 남으면 지난 것으로 보고 새로 받아요 (auth-js EXPIRY_MARGIN_MS) */
const EXPIRY_MARGIN_MS = 90_000;

/**
 * 이 기기에 남아 있는 로그인. 인터넷 없이 열었는데 접속 표(1시간)가 지났으면 SDK는 갱신하지 못해 "세션 없음"이라고 답해요.
 * 그래도 세션은 지우지 않고 남겨 둬서(서버가 거절했을 때만 지우고 SIGNED_OUT을 알려요), 남아 있으면 아직 로그인한 상태로 봐요.
 * 표를 새로 받을 때까지는 AuthState.kept가 true라 동기화·내 공유·프로필은 쉬어요.
 */
function keptLogin(): { user: AuthUser; expired: boolean } | null {
  try {
    const kept = JSON.parse(window.localStorage.getItem(AUTH_STORAGE_KEY) ?? 'null') as { refresh_token?: unknown; expires_at?: unknown; user?: SessionUserLike } | null;
    const user = typeof kept?.refresh_token === 'string' && kept.refresh_token ? toUser(kept) : null;
    return user ? { user, expired: typeof kept?.expires_at !== 'number' || kept.expires_at * 1000 - Date.now() < EXPIRY_MARGIN_MS } : null;
  } catch {
    return null;
  }
}

/** SDK가 준 세션 → 상태. 세션이 없어도 남은 로그인이 있으면(stay) 그 계정으로 봐요 */
function loginState(session: { user?: SessionUserLike } | null | undefined, stay: boolean): Pick<AuthState, 'status' | 'user' | 'kept'> {
  const user = toUser(session);
  if (user) return { status: 'signed-in', user, kept: false };
  const kept = stay ? keptLogin() : null;
  return kept ? { status: 'signed-in', user: kept.user, kept: true } : { status: 'signed-out', user: null, kept: false };
}

let retryArmed = false;
/** 연결되거나 화면을 다시 볼 때 로그인 확인을 한 번 더 해요 */
function retryAuthLater(): void {
  if (retryArmed) return;
  retryArmed = true;
  const retry = () => {
    if (isOffline() || document.visibilityState === 'hidden') return;
    retryArmed = false;
    window.removeEventListener('online', retry);
    document.removeEventListener('visibilitychange', retry);
    void initAuth();
  };
  window.addEventListener('online', retry);
  document.addEventListener('visibilitychange', retry);
}

/** SDK 오류 객체에서 코드·상태만 꺼내요 (원문은 쓰지 않아요) */
function errorInput(error: unknown): AuthErrorInput {
  const bag = typeof error === 'object' && error !== null ? (error as { code?: unknown; status?: unknown }) : {};
  return {
    code: typeof bag.code === 'string' ? bag.code : null,
    status: typeof bag.status === 'number' ? bag.status : null,
    offline: isOffline(),
  };
}

// ───────────── 시작 ─────────────

let initPromise: Promise<void> | null = null;

/** 주소창의 로그인 오류(제공자 화면에서 거부, 만료 등)를 읽어요. 원문(error_description)은 쓰지 않고 코드만 봐요. */
function readLinkError(): string | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = search.get('error_code') ?? hash.get('error_code') ?? search.get('error') ?? hash.get('error');
  if (!code) return null;
  return authErrorMessage({ code });
}

/**
 * 로그인 복귀 주소(?code=…)로 들어왔는데 세션이 없으면: 로그인을 시작한 브라우저(앱이면 그 WebView)가 아니라서
 * PKCE 확인 값이 없거나, 이미 쓴 값이에요. 처음부터 다시 하게 안내하고, 다시 불러와도 같은 안내가 뜨지 않게 주소에서 code를 지워요.
 */
function unusedCodeError(): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  window.history.replaceState(window.history.state, '', url.toString());
  return authErrorMessage({ code: 'flow_state_not_found' });
}

/**
 * 로그인 상태를 불러오고 변화를 구독해요. 여러 번 불러도 한 번만 실행돼요.
 * 클라우드가 설정되지 않았으면 아무것도 하지 않아요 (SDK도 불러오지 않아요).
 */
export function initAuth(): Promise<void> {
  if (initPromise) return initPromise;
  if (!isCloudConfigured()) {
    initPromise = Promise.resolve();
    return initPromise;
  }
  // 인터넷 없이 열었는데 접속 표가 지났으면 SDK를 부르지 않아요: 갱신에 한 번 실패하면 SDK가 1분 동안 다시 해 보지 않아서, 연결된 뒤가 늦어져요
  if (isOffline() && keptLogin()?.expired) {
    if (!getAuthState().kept) setState(loginState(null, true));
    retryAuthLater();
    return Promise.resolve();
  }
  initPromise = (async () => {
    const linkError = readLinkError();
    // Apple 확인(회원탈퇴 전)을 취소하고 /auth?error= 로 돌아왔어요: 확인 표시와 탈퇴 화면으로 돌아갈 경로를 지워요
    // (남겨 두면 설정을 열 때 탈퇴 창이 저절로 열려요)
    if (linkError && readAppleConfirm()) {
      clearAppleConfirm();
      consumeReturnPath();
    }
    const client = await getSupabase();
    if (!client) {
      // SDK 청크를 못 불러왔어요 (오프라인 등). 로컬 기록은 그대로 쓸 수 있어요.
      const next = loginState(null, true);
      setState({ ...next, linkError });
      initPromise = null;
      if (next.kept) retryAuthLater();
      return;
    }
    client.auth.onAuthStateChange((event, session) => setState({ ...loginState(session, event === 'INITIAL_SESSION'), recovery: false }));
    try {
      const { data } = await client.auth.getSession();
      const next = loginState(data.session, true);
      setState({ ...next, linkError: linkError ?? (next.user ? null : unusedCodeError()), recovery: false });
    } catch {
      setState({ ...loginState(null, true), linkError });
    }
  })();
  return initPromise;
}

// ───────────── 훅 ─────────────

/** 로그인 상태. 처음 쓰일 때 initAuth()를 불러요. */
export function useAuth(): AuthState {
  const snapshot = useSyncExternalStore(subscribeAuth, getAuthState, getAuthState);
  useEffect(() => {
    void initAuth();
  }, []);
  return snapshot;
}

async function withClient(run: (client: SupabaseClient) => Promise<AuthResult>, fallback = '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.'): Promise<AuthResult> {
  if (!isCloudConfigured()) return { ok: false, error: '이 버전은 이 기기에만 저장해요. 로그인 없이 모든 기능을 쓸 수 있어요.' };
  const client = await getSupabase();
  if (!client) return { ok: false, error: '로그인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' };
  try {
    return await run(client);
  } catch (error) {
    return { ok: false, error: authErrorMessage(errorInput(error), { fallback }) };
  }
}

// ───────────── 외부 계정 로그인 ─────────────

/** 이 기기에서 보여 줄 로그인 방법 (순서 그대로 버튼을 그려요). 웹·아이폰 앱은 카카오·구글·Apple, 안드로이드 앱은 카카오·구글. */
export function availableProviders(): AuthProvider[] {
  return providersFor(getNativeApp());
}

export interface SignInOptions {
  /** 로그인을 마치면 돌아갈 같은 사이트 경로 (예: '/plan?trip=…'). 안전하지 않으면 무시해요. */
  returnTo?: string | null;
}

function failure(input: AuthErrorInput, provider: AuthProvider): AuthResult {
  const error = authErrorMessage({ ...input, offline: input.offline ?? isOffline() }, { provider });
  return isCancelError(input) ? { ok: false, error, cancelled: true } : { ok: false, error };
}

/** Apple 이름 (처음 로그인할 때만 와요). 한글·한자·가나면 성+이름 붙여서, 아니면 이름 성 순서. */
function appleFullName(givenName?: string, familyName?: string): string | undefined {
  if (!givenName && !familyName) return undefined;
  const text = `${familyName ?? ''}${givenName ?? ''}`;
  if (/[\u3040-\u30ff\u3131-\u318e\uac00-\ud7a3\u4e00-\u9fff]/.test(text)) return text;
  return [givenName, familyName].filter(Boolean).join(' ');
}

/**
 * 외부 계정으로 로그인(처음이면 가입)해요.
 * - 브라우저: 제공자 화면으로 페이지를 옮겼다가 /auth 로 돌아오면 SDK가 ?code= 를 세션으로 바꿔요(PKCE).
 * - 앱(시스템 인증 창 기능): 이 WebView에서 로그인 주소만 만들고(확인 값은 이 WebView 저장소에) 앱이 시스템 인증 창으로 열어요.
 *   앱이 tripdiary://auth?code= 를 받으면 이 WebView를 /auth?code=…&from=app 으로 옮겨 같은 방식으로 세션을 만들어요.
 * - 아이폰 앱 + Apple: 앱의 Apple 로그인 창에서 받은 idToken을 nonce와 함께 Supabase에 넘겨요.
 */
export function signInWithProvider(provider: AuthProvider, options: SignInOptions = {}): Promise<AuthResult> {
  if (!AUTH_PROVIDERS.includes(provider)) return Promise.resolve({ ok: false, error: '로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
  if (!availableProviders().includes(provider)) return Promise.resolve({ ok: false, error: '이 기기에서는 이 방법으로 로그인할 수 없어요. 다른 방법으로 로그인해 주세요.' });
  return withClient(async (client) => {
    if (options.returnTo !== undefined && options.returnTo !== null) saveReturnPath(options.returnTo);
    const app = getNativeApp();
    const route = signInRoute(provider, app);

    if (route === 'app-apple-native') {
      const nonce = createNonce();
      const apple = await appleNativeSignIn(await sha256Hex(nonce));
      if (!apple.ok) return failure({ reason: apple.reason }, provider);
      const { idToken, givenName, familyName } = apple.credential;
      const { error } = await client.auth.signInWithIdToken({ provider: 'apple', token: idToken, nonce });
      if (error) return failure(errorInput(error), provider);
      const fullName = appleFullName(givenName, familyName);
      if (fullName) {
        // 실패해도 로그인은 끝났어요. 이름은 다음에 프로필에서 정할 수 있어요.
        await client.auth.updateUser({ data: { full_name: fullName, given_name: givenName, family_name: familyName } }).catch(() => undefined);
      }
      return { ok: true, message: '반가워요. 여행을 이어가 볼까요?' };
    }

    return startOAuth(client, provider, route, app);
  });
}

/** 제공자 화면으로 보내요: 앱이면 시스템 인증 창(app-external), 아니면 페이지 이동. */
async function startOAuth(client: SupabaseClient, provider: AuthProvider, route: SignInRoute, app: NativeAppInfo | null): Promise<AuthResult> {
  if (route === 'app-external' && app) {
    const { data, error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: app.authRedirect, skipBrowserRedirect: true } });
    if (error) return failure(errorInput(error), provider);
    const base = getCloudConfig()?.url;
    if (!data?.url || !base || !isAuthorizeUrl(data.url, base, app.authRedirect)) return failure({ reason: 'invalid' }, provider);
    const opened = await openExternalAuth(data.url);
    if (!opened.ok) return failure({ reason: opened.reason }, provider);
    return { ok: true, message: '로그인을 마무리하고 있어요.', redirecting: true };
  }

  const { error } = await client.auth.signInWithOAuth({ provider, options: { redirectTo: authRedirectUrl() } });
  if (error) return failure(errorInput(error), provider);
  return { ok: true, message: '로그인 화면으로 이동해요.', redirecting: true };
}

/** 이 기기에서만 로그아웃해요. 기기에 저장된 여행 기록은 지우지 않아요. */
export function signOut(): Promise<AuthResult> {
  const done: AuthResult = { ok: true, message: '로그아웃했어요. 이 기기의 여행 기록은 그대로예요.' };
  // 접속 표가 지난 채 인터넷이 없으면 SDK는 갱신을 포기할 때까지(약 30초) 기다려요 → 그 사이 창을 닫아도 로그인이 남지 않게 여기서 지워요
  if (isOffline() && keptLogin()?.expired) {
    window.localStorage.removeItem(AUTH_STORAGE_KEY);
    setState({ ...loginState(null, false), recovery: false });
    return Promise.resolve(done);
  }
  return withClient(async (client) => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    // 서버에 알리지 못해도 이 기기의 로그인을 지웠으면 로그아웃한 거예요
    if (error && keptLogin()) return { ok: false, error: authErrorMessage(errorInput(error), { fallback: '로그아웃하지 못했어요.' }) };
    setState({ recovery: false });
    return done;
  });
}

const PHOTO_BUCKET = 'photos';

/** photos/<uid>/ 아래 파일 경로를 모두 모아요 (폴더는 한 단계씩 내려가요). */
async function listOwnObjects(client: SupabaseClient, prefix: string, depth = 0): Promise<string[]> {
  if (depth > 3) return [];
  const paths: string[] = [];
  for (let offset = 0; ; offset += 1000) {
    const { data, error } = await client.storage.from(PHOTO_BUCKET).list(prefix, { limit: 1000, offset });
    if (error) throw error;
    for (const entry of data) {
      const path = `${prefix}/${entry.name}`;
      // 폴더 항목은 id가 null이에요
      if (entry.id === null) paths.push(...(await listOwnObjects(client, path, depth + 1)));
      else paths.push(path);
    }
    if (data.length < 1000) break;
  }
  return paths;
}

// ───────────── 회원탈퇴 전 Apple 확인 (심사 지침 5.1.1(v)) ─────────────

/** 아이폰 앱 Apple 로그인 창에서 받은 authorizationCode (5분, 한 번만). 메모리에만 두고 탈퇴 때 서버에 넘긴 뒤 지워요. */
let nativeAppleCode: { uid: string; code: string } | null = null;

/** 이 사용자의 Apple 연결을 이미 끊었어요(그 뒤 삭제가 실패해 다시 시도할 때 Apple 확인을 또 하지 않게). 메모리에만 두고 창을 닫으면 잊어요. */
let appleRevokedFor: string | null = null;

/** 탈퇴 화면으로 돌아올 경로 */
export const APPLE_CONFIRM_RETURN = '/settings?tab=security';

/**
 * 회원탈퇴 전에 Apple로 한 번 더 확인해요(Apple 연결을 끊는 데 필요한 값을 받아요).
 * - 아이폰 앱(기능 auth.appleCode_v1): Apple 로그인 창 → 성공하면 { ok: true }(redirecting 없음) → 곧바로 deleteAccount({ revokeApple: true })
 * - 그 밖(브라우저, 안드로이드 앱, 옛 iOS 앱): Supabase Apple 로그인으로 이동 → { ok: true, redirecting: true }.
 *   돌아오면 appleConfirmState()가 'ready'예요.
 */
export function confirmAppleForDeletion(): Promise<AuthResult> {
  return withClient(async (client) => {
    const { data } = await client.auth.getUser();
    const uid = data.user?.id;
    if (!uid) return { ok: false, error: '로그인한 뒤에 탈퇴할 수 있어요.' };
    nativeAppleCode = null;
    const app = getNativeApp();
    const route = appleConfirmRoute(app);

    if (route === 'app-apple-native') {
      const apple = await appleNativeSignIn(await sha256Hex(createNonce()), { withCode: true });
      if (!apple.ok) return failure({ reason: apple.reason }, 'apple');
      const code = apple.credential.authorizationCode;
      if (!code) return { ok: false, error: 'Apple 확인을 마치지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
      nativeAppleCode = { uid, code };
      return { ok: true, message: 'Apple로 확인했어요.' };
    }

    // 지금 세션의 표지를 남겨요. 돌아온 세션이 이것과 같으면 Apple 로그인을 마치지 않은 것이에요.
    const { data: current } = await client.auth.getSession();
    const accessToken = current.session?.access_token;
    if (!accessToken || !markAppleConfirm(uid, await appleSessionTag(accessToken))) {
      return { ok: false, error: 'Apple 확인을 시작하지 못했어요. 잠시 뒤 다시 시도해 주세요.' };
    }
    saveReturnPath(APPLE_CONFIRM_RETURN);
    const started = await startOAuth(client, 'apple', route, app);
    if (!started.ok) clearAppleConfirm();
    return started;
  });
}

/**
 * Apple 확인 상태 (설정 화면을 열 때 봐요).
 * - none: 확인 중이 아님
 * - ready: 확인을 마쳐서 탈퇴하면 Apple 연결도 끊을 수 있어요
 * - missing: 확인하고 돌아왔지만 Apple이 끊는 데 쓸 값을 주지 않았어요(탈퇴는 할 수 있어요)
 * - mismatch: 다른 계정으로 돌아왔어요 → 탈퇴를 이어가지 않아요(기록은 지워요)
 */
export type AppleConfirmState = 'none' | 'ready' | 'missing' | 'mismatch';

export async function appleConfirmState(): Promise<AppleConfirmState> {
  if (!isCloudConfigured()) return 'none';
  const marker = readAppleConfirm();
  if (!marker && !nativeAppleCode) {
    // 확인 중이 아니에요(30분이 지났거나 처음부터 없음): 이미 불러온 세션에 남은 Apple 토큰을 지워요
    if (isSupabaseLoaded()) await dropProviderTokens(await getSupabase());
    return 'none';
  }
  await initAuth();
  const client = await getSupabase();
  if (!client) return 'none';
  try {
    const { data } = await client.auth.getSession();
    const session = data.session;
    const uid = session?.user?.id;
    if (!uid) return 'none';
    if (nativeAppleCode) return nativeAppleCode.uid === uid ? 'ready' : 'none';
    if (!marker) return 'none';
    if (marker.uid !== uid) {
      clearAppleConfirm();
      await dropProviderTokens(client);
      return 'mismatch';
    }
    if (!(await isNewSession(marker, session.access_token))) {
      // 확인을 시작할 때의 세션 그대로예요(Apple 화면에서 돌아오지 않음). 남은 Apple 토큰으로 확인 없이 ready가 되지 않게 해요.
      clearAppleConfirm();
      await dropProviderTokens(client);
      return 'none';
    }
    return session.provider_refresh_token ? 'ready' : 'missing';
  } catch {
    return 'none';
  }
}

/** 확인을 시작한 뒤 새로 받은 세션인지(표시의 세션 표지와 다른지). 옛 모양 표시(표지 없음)는 아니라고 봐요. */
async function isNewSession(marker: { session: string | null }, accessToken: string | undefined): Promise<boolean> {
  if (!marker.session || !accessToken) return false;
  return (await appleSessionTag(accessToken)) !== marker.session;
}

/** Apple 확인(웹)을 시작해서 아직 돌아오지 않았는지. 로그인 화면이 복귀 토스트를 띄울지 정할 때 봐요. */
export function isAppleConfirmPending(): boolean {
  return readAppleConfirm() !== null;
}

let revokeConfigured: Promise<boolean | null> | null = null;

/**
 * 서버에 Apple 철회 설정이 있는지. true·false는 기억하고, 읽지 못하면(null) 다음에 다시 물어요.
 * false면 화면이 Apple 확인 단계를 숨기고 바로 탈퇴 + 직접 끊는 안내만 보여 줘요.
 */
export function appleRevokeAvailable(): Promise<boolean | null> {
  if (revokeConfigured) return revokeConfigured;
  const pending = fetchAppleRevokeConfigured().then((value) => {
    if (value === null) revokeConfigured = null;
    return value;
  });
  revokeConfigured = pending;
  return pending;
}

/**
 * Supabase Apple 로그인은 Apple 토큰(provider_refresh_token)을 이 기기의 로그인 정보(localStorage `ttotteona:auth`)에 같이 저장해요.
 * 확인이 끝나면(철회 성공·실패, 창 닫기, 30분 지남) 세션을 다시 받아 Apple 토큰이 빠진 세션으로 덮어요.
 * Supabase의 refresh 응답에는 provider 토큰이 없어요. 실패해도 조용히 넘어가요.
 */
async function dropProviderTokens(client: SupabaseClient | null): Promise<void> {
  if (!client) return;
  try {
    const { data } = await client.auth.getSession();
    if (!data.session?.provider_refresh_token && !data.session?.provider_token) return;
    await client.auth.refreshSession();
  } catch {
    /* 다음에 확인 상태를 볼 때 다시 지워요 */
  }
}

/** Apple 확인을 그만둬요(탈퇴 창을 닫았을 때). 웹 확인 중이었다면 세션에 남은 Apple 토큰도 지워요. */
export function cancelAppleConfirm(): void {
  const wasConfirming = readAppleConfirm() !== null;
  nativeAppleCode = null;
  appleRevokedFor = null;
  clearAppleConfirm();
  if (wasConfirming && isCloudConfigured()) {
    void getSupabase()
      .then(dropProviderTokens)
      .catch(() => undefined);
  }
}

/** 확인해 둔 값으로 서버에 Apple 연결 끊기를 부탁해요. 값이 없거나 실패하면 'failed'. 값은 한 번 쓰고 지워요. */
async function revokeAppleLink(client: SupabaseClient, uid: string): Promise<AppleRevokeOutcome> {
  const native = nativeAppleCode;
  const marker = readAppleConfirm();
  nativeAppleCode = null;
  clearAppleConfirm();
  try {
    const { data } = await client.auth.getSession();
    const session = data.session;
    if (!session?.access_token || session.user?.id !== uid) return 'failed';
    let proof: AppleRevokeProof | null = null;
    if (native && native.uid === uid) proof = { authorizationCode: native.code };
    else if (marker && marker.uid === uid && session.provider_refresh_token && (await isNewSession(marker, session.access_token))) {
      proof = { refreshToken: session.provider_refresh_token };
    }
    if (!proof) return 'failed';
    return await requestAppleRevoke(session.access_token, proof);
  } catch {
    return 'failed';
  } finally {
    await dropProviderTokens(client);
  }
}

export interface DeleteAccountOptions {
  /** Apple 연결도 끊어요(confirmAppleForDeletion으로 확인한 뒤). 실패해도 탈퇴는 이어가요. */
  revokeApple?: boolean;
}

/** appleRevoke: revokeApple을 요청했을 때만 있어요 */
export type DeleteAccountResult = AuthResult & { appleRevoke?: AppleRevokeOutcome };

/**
 * 회원탈퇴: (Apple 연결 끊기 시도 →) 클라우드의 사진 파일 → 여행·공유·차단·신고·프로필 행 → 계정 순서로 지워요.
 * Apple 연결 끊기는 계정을 지우기 전에 해요(서버가 이 사용자의 JWT로 Apple 연결을 확인해요). 실패해도 사용자가 막히지 않게 탈퇴를 이어가고,
 * 결과(appleRevoke)를 화면에 알려요.
 * 이 기기의 기록은 지우지 않아요 (기기 기록 지우기는 설정의 "빈 여행장으로 시작"으로 따로 해요).
 * 부르는 쪽에서 되돌릴 수 없다는 확인창을 먼저 띄워요.
 */
export async function deleteAccount(options: DeleteAccountOptions = {}): Promise<DeleteAccountResult> {
  let appleRevoke: AppleRevokeOutcome | undefined;
  const result = await withClient(async (client) => {
    const { data } = await client.auth.getUser();
    const uid = data.user?.id;
    if (!uid) return { ok: false, error: '로그인한 뒤에 탈퇴할 수 있어요.' };

    if (options.revokeApple) {
      appleRevoke = appleRevokedFor === uid ? 'revoked' : await revokeAppleLink(client, uid);
      if (appleRevoke === 'revoked') appleRevokedFor = uid;
    }

    const paths = await listOwnObjects(client, uid);
    for (let index = 0; index < paths.length; index += 100) {
      const { error } = await client.storage.from(PHOTO_BUCKET).remove(paths.slice(index, index + 100));
      if (error) return { ok: false, error: '클라우드 사진을 지우지 못했어요. 계정과 기록은 그대로예요. 잠시 뒤 다시 시도해 주세요.' };
    }
    const remaining = await client.rpc('remaining_photo_objects');
    if (remaining.error || (typeof remaining.data === 'number' && remaining.data > 0)) {
      return { ok: false, error: '클라우드 사진이 아직 남아 있어요. 계정과 기록은 그대로예요. 잠시 뒤 다시 시도해 주세요.' };
    }
    const deleted = await client.rpc('delete_my_account');
    if (deleted.error) return { ok: false, error: '계정을 지우지 못했어요. 클라우드 기록은 그대로예요. 잠시 뒤 다시 시도해 주세요.' };

    appleRevokedFor = null;
    await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setState({ status: 'signed-out', user: null, recovery: false });
    return {
      ok: true,
      message:
        appleRevoke === 'revoked'
          ? '탈퇴했어요. 클라우드의 계정과 기록을 모두 지우고 Apple 연결도 끊었어요. 이 기기의 기록은 그대로예요.'
          : '탈퇴했어요. 클라우드의 계정과 기록을 모두 지웠어요. 이 기기의 기록은 그대로예요.',
    };
  });
  return appleRevoke ? { ...result, appleRevoke } : result;
}
