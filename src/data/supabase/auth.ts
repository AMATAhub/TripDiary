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
import { appleNativeSignIn, createNonce, isAuthorizeUrl, openExternalAuth, providersFor, sha256Hex, signInRoute } from '@/platform/native/auth';
import { getSupabase } from './client';
import { AUTH_PROVIDERS, type AuthProvider, type AuthState, type SessionUserLike, getAuthState, setAuthState, subscribeAuth, toAuthUser } from './authState';
import { type AuthErrorInput, authErrorMessage, isCancelError } from './authErrors';
import { authRedirectUrl, getCloudConfig, isCloudConfigured } from './config';
import { saveReturnPath } from './loginFlow';

export type { AccountProvider, AuthProvider, AuthState, AuthStatus, AuthUser } from './authState';
export { AUTH_PROVIDERS, PROVIDER_LABELS, getAuthState, subscribeAuth } from './authState';
export { clearLoginDeferred, consumeReturnPath, deferLogin, isLoginDeferred, sanitizeReturnPath, saveReturnPath, shouldOfferLogin } from './loginFlow';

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
  initPromise = (async () => {
    const linkError = readLinkError();
    const client = await getSupabase();
    if (!client) {
      // SDK 청크를 못 불러왔어요 (오프라인 등). 로컬 기록은 그대로 쓸 수 있어요.
      setState({ status: 'signed-out', linkError });
      initPromise = null;
      return;
    }
    client.auth.onAuthStateChange((_event, session) => {
      const user = toUser(session);
      setState({ status: user ? 'signed-in' : 'signed-out', user, recovery: false });
    });
    try {
      const { data } = await client.auth.getSession();
      const user = toUser(data.session);
      setState({ status: user ? 'signed-in' : 'signed-out', user, linkError: linkError ?? (user ? null : unusedCodeError()), recovery: false });
    } catch {
      setState({ status: 'signed-out', user: null, linkError });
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
  });
}

/** 이 기기에서만 로그아웃해요. 기기에 저장된 여행 기록은 지우지 않아요. */
export function signOut(): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return { ok: false, error: authErrorMessage(errorInput(error), { fallback: '로그아웃하지 못했어요.' }) };
    setState({ recovery: false });
    return { ok: true, message: '로그아웃했어요. 이 기기의 여행 기록은 그대로예요.' };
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

/**
 * 회원탈퇴: 클라우드의 사진 파일 → 여행·공유·차단·신고·프로필 행 → 계정 순서로 지워요.
 * 이 기기의 기록은 지우지 않아요 (기기 기록 지우기는 설정의 "빈 여행장으로 시작"으로 따로 해요).
 * 부르는 쪽에서 되돌릴 수 없다는 확인창을 먼저 띄워요.
 */
export function deleteAccount(): Promise<AuthResult> {
  return withClient(async (client) => {
    const { data } = await client.auth.getUser();
    const uid = data.user?.id;
    if (!uid) return { ok: false, error: '로그인한 뒤에 탈퇴할 수 있어요.' };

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

    await client.auth.signOut({ scope: 'local' }).catch(() => undefined);
    setState({ status: 'signed-out', user: null, recovery: false });
    return { ok: true, message: '탈퇴했어요. 클라우드의 계정과 기록을 모두 지웠어요. 이 기기의 기록은 그대로예요.' };
  });
}
