/**
 * 로그인 상태 저장소와 인증 동작.
 *
 * - 클라우드가 설정되지 않은 빌드에서는 status가 'disabled'이고, 어떤 네트워크 요청도 하지 않아요.
 * - 동작 함수는 예외를 던지지 않고 `{ ok, message | error }`를 돌려줘요. 오류 문구는 한국어(해요체)로
 *   바꿔서 돌려주고, 서버 원문(error.message)은 화면에 그대로 보여 주지 않아요.
 * - 인증 메일 복귀 주소는 `${location.origin}/auth` (BrowserRouter) — 대시보드 Redirect URLs에 등록해요.
 */
import { useEffect, useSyncExternalStore } from 'react';
import type { AuthError, Session, SupabaseClient } from '@supabase/supabase-js';
import { getSupabase } from './client';
import { type AuthState, type AuthUser, getAuthState, setAuthState, subscribeAuth } from './authState';
import { authRedirectUrl, isCloudConfigured } from './config';

export type { AuthState, AuthStatus, AuthUser } from './authState';
export { getAuthState, subscribeAuth } from './authState';

export type AuthResult = { ok: true; message: string } | { ok: false; error: string };

const state = (): AuthState => getAuthState();
const setState = setAuthState;

function toUser(session: Session | null): AuthUser | null {
  if (!session?.user) return null;
  return { id: session.user.id, email: session.user.email ?? null };
}

// ───────────── 시작 ─────────────

let initPromise: Promise<void> | null = null;

/** 주소창의 인증 오류(만료된 링크 등)를 읽어요. 값은 화면에 쓰지 않고 종류만 판단해요. */
function readLinkError(): string | null {
  if (typeof window === 'undefined') return null;
  const search = new URLSearchParams(window.location.search);
  const hash = new URLSearchParams(window.location.hash.replace(/^#/, ''));
  const code = search.get('error_code') ?? hash.get('error_code') ?? search.get('error') ?? hash.get('error');
  if (!code) return null;
  if (/expired|otp_expired/i.test(code)) return '인증 링크가 만료됐어요. 이 화면에서 메일을 다시 요청해 주세요.';
  return '인증 링크를 처리하지 못했어요. 같은 브라우저의 로그인 화면에서 메일을 다시 요청해 주세요.';
}

/**
 * 메일 링크(?code=…)로 들어왔는데 세션이 없으면: 메일을 요청한 브라우저가 아니라서(PKCE 확인 값이 없음) SDK가 링크를 쓰지 못한 거예요.
 * 가입 확인은 서버에서 이미 끝났을 수 있어서 로그인을 안내하고, 재설정은 같은 브라우저에서 다시 요청하게 해요.
 * 다시 불러와도 같은 안내가 뜨지 않게 주소에서 code를 지워요.
 */
function unusedCodeError(recovery: boolean): string | null {
  if (typeof window === 'undefined') return null;
  const url = new URL(window.location.href);
  if (!url.searchParams.has('code')) return null;
  url.searchParams.delete('code');
  window.history.replaceState(window.history.state, '', url.toString());
  return recovery
    ? '재설정 링크는 메일을 요청한 브라우저에서 열어야 해요. 이 화면에서 메일을 다시 요청해 주세요.'
    : '이 브라우저에서는 메일 링크로 바로 로그인하지 못했어요. 이메일 인증은 끝났을 수 있으니 여기서 로그인해 주세요.';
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
    const recoveryHint = typeof window !== 'undefined' && new URLSearchParams(window.location.search).get('mode') === 'update';
    const client = await getSupabase();
    if (!client) {
      // SDK 청크를 못 불러왔어요 (오프라인 등). 로컬 기록은 그대로 쓸 수 있어요.
      setState({ status: 'signed-out', linkError });
      initPromise = null;
      return;
    }
    client.auth.onAuthStateChange((event, session) => {
      const user = toUser(session);
      setState({
        status: user ? 'signed-in' : 'signed-out',
        user,
        recovery: event === 'PASSWORD_RECOVERY' ? true : event === 'SIGNED_OUT' ? false : state().recovery,
      });
    });
    try {
      const { data } = await client.auth.getSession();
      const user = toUser(data.session);
      setState({ status: user ? 'signed-in' : 'signed-out', user, linkError: linkError ?? (user ? null : unusedCodeError(recoveryHint)), recovery: state().recovery || (recoveryHint && !!user) });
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

// ───────────── 입력 검증 ─────────────

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

export function validateEmail(email: string): string | null {
  const value = email.trim();
  if (!value) return '이메일을 입력해 주세요.';
  if (value.length > 254 || !EMAIL_RE.test(value)) return '이메일 형식을 확인해 주세요. 예: name@example.com';
  return null;
}

export function validatePassword(password: string): string | null {
  if (!password) return '비밀번호를 입력해 주세요.';
  if (password.length < 8) return '비밀번호는 8자 이상이에요.';
  if (new TextEncoder().encode(password).length > 72) return '비밀번호가 너무 길어요. 72바이트 이하로 정해 주세요.';
  return null;
}

// ───────────── 오류 문구 ─────────────

function friendlyError(error: AuthError | Error | null | undefined, fallback: string): string {
  if (!error) return fallback;
  const code = 'code' in error && typeof error.code === 'string' ? error.code : '';
  const status = 'status' in error && typeof error.status === 'number' ? error.status : 0;
  if (typeof navigator !== 'undefined' && navigator.onLine === false) return '인터넷에 연결되어 있지 않아요. 기기에 저장된 기록은 그대로예요.';
  switch (code) {
    case 'invalid_credentials':
      return '이메일 또는 비밀번호가 맞지 않아요.';
    case 'email_not_confirmed':
      return '아직 이메일 인증을 마치지 않았어요. 받은 편지함의 인증 메일을 확인해 주세요.';
    case 'user_already_exists':
    case 'email_exists':
      return '이미 가입한 이메일이에요. 로그인하거나 비밀번호를 재설정해 주세요.';
    case 'weak_password':
      return '더 안전한 비밀번호가 필요해요. 숫자와 기호를 섞어 주세요.';
    case 'same_password':
      return '지금 쓰는 비밀번호와 달라야 해요.';
    case 'over_email_send_rate_limit':
    case 'over_request_rate_limit':
      return '요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.';
    case 'signup_disabled':
      return '지금은 새로 가입할 수 없어요.';
    case 'session_not_found':
    case 'refresh_token_not_found':
      return '로그인 시간이 지났어요. 다시 로그인해 주세요.';
  }
  if (status === 429) return '요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.';
  if (status >= 500 || status === 0) return '서버에 연결하지 못했어요. 기기에 저장된 기록은 그대로예요.';
  return fallback;
}

async function withClient(run: (client: SupabaseClient) => Promise<AuthResult>): Promise<AuthResult> {
  if (!isCloudConfigured()) return { ok: false, error: '이 버전은 이 기기에만 저장해요. 로그인 없이 모든 기능을 쓸 수 있어요.' };
  const client = await getSupabase();
  if (!client) return { ok: false, error: '로그인 기능을 불러오지 못했어요. 인터넷 연결을 확인해 주세요.' };
  try {
    return await run(client);
  } catch (error) {
    return { ok: false, error: friendlyError(error instanceof Error ? error : null, '처리하지 못했어요. 잠시 뒤 다시 시도해 주세요.') };
  }
}

// ───────────── 동작 ─────────────

export function signUp(email: string, password: string): Promise<AuthResult> {
  return withClient(async (client) => {
    const { data, error } = await client.auth.signUp({
      email: email.trim(),
      password,
      options: { emailRedirectTo: authRedirectUrl() },
    });
    if (error) return { ok: false, error: friendlyError(error, '가입하지 못했어요. 잠시 뒤 다시 시도해 주세요.') };
    if (data.session) return { ok: true, message: '가입했어요. 여행을 시작해 볼까요?' };
    return { ok: true, message: '가입 확인 메일을 보냈어요. 받은 편지함에서 인증해 주세요.' };
  });
}

export function signIn(email: string, password: string): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.signInWithPassword({ email: email.trim(), password });
    if (error) return { ok: false, error: friendlyError(error, '로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.') };
    return { ok: true, message: '반가워요. 여행을 이어가 볼까요?' };
  });
}

/**
 * 구글 계정으로 로그인(처음이면 가입)해요. 구글 화면으로 넘어갔다가 /auth 로 돌아오면
 * SDK가 주소의 ?code= 를 읽어 세션으로 바꿔요(PKCE). 돌아올 주소는 Supabase Redirect URLs에 있어야 해요.
 */
export function signInWithGoogle(): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.signInWithOAuth({ provider: 'google', options: { redirectTo: authRedirectUrl() } });
    if (error) return { ok: false, error: friendlyError(error, '구글로 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.') };
    return { ok: true, message: '구글 로그인 화면으로 이동해요.' };
  });
}

/** 이 기기에서만 로그아웃해요. 기기에 저장된 여행 기록은 지우지 않아요. */
export function signOut(): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.signOut({ scope: 'local' });
    if (error) return { ok: false, error: friendlyError(error, '로그아웃하지 못했어요.') };
    setState({ recovery: false });
    return { ok: true, message: '로그아웃했어요. 이 기기의 여행 기록은 그대로예요.' };
  });
}

export function requestPasswordReset(email: string): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.resetPasswordForEmail(email.trim(), { redirectTo: authRedirectUrl('update') });
    // 가입 여부를 알려 주지 않으려고, 대부분의 실패도 같은 안내를 보여 줘요 (요청 제한·서버 오류만 따로).
    if (error && (error.status === 429 || (error.status ?? 0) >= 500)) {
      return { ok: false, error: friendlyError(error, '메일을 보내지 못했어요. 잠시 뒤 다시 시도해 주세요.') };
    }
    return { ok: true, message: '가입한 이메일이면 재설정 메일이 도착해요. 받은 편지함을 확인해 주세요.' };
  });
}

/** 재설정 메일 링크로 돌아왔거나 로그인한 상태에서 새 비밀번호를 정해요. */
export function updatePassword(password: string): Promise<AuthResult> {
  return withClient(async (client) => {
    const { error } = await client.auth.updateUser({ password });
    if (error) return { ok: false, error: friendlyError(error, '비밀번호를 바꾸지 못했어요. 이전 비밀번호는 그대로예요.') };
    setState({ recovery: false });
    return { ok: true, message: '비밀번호를 바꿨어요.' };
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
