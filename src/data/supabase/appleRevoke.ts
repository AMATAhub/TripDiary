/**
 * 회원탈퇴 때 Apple 연결 끊기 (웹 쪽). App Store 심사 지침 5.1.1(v): Sign in with Apple을 쓰면 탈퇴 때 Apple 토큰을 철회해요.
 *
 * - 서버 함수 POST /api/apple-revoke (api/apple-revoke.ts)가 비밀 키로 Apple에 철회를 요청해요. 웹은 값만 넘겨요.
 *   - 아이폰 앱: Apple 로그인 창에서 막 받은 authorizationCode
 *   - 웹·안드로이드 앱·옛 iOS 앱: Supabase Apple 로그인으로 한 번 더 확인한 세션의 provider_refresh_token
 * - 페이지를 떠났다 돌아오는 확인(웹)은 이 기기에 "누가 언제, 어느 세션에서 확인을 시작했는지"를 30분 남겨요(APPLE_CONFIRM_KEY).
 *   돌아온 세션이 다른 사용자면 탈퇴를 이어가지 않고, 시작할 때와 같은 세션이면(Apple 로그인을 마치지 않음) 확인한 것으로 치지 않아요.
 * - Apple 토큰은 서버에 보관하지 않아요. 웹 확인 중에는 Supabase가 provider_refresh_token을 이 기기의 로그인 정보
 *   (localStorage `ttotteona:auth`)에 잠깐 같이 두고, 확인이 끝나면(철회 성공·실패, 창 닫기, 30분 지남) auth.ts가
 *   세션을 다시 받아(refreshSession) 토큰이 빠진 세션으로 덮어요.
 */
import { getNow } from '@/platform/clock';

export const APPLE_CONFIRM_KEY = 'ttotteona:apple-confirm';
export const APPLE_REVOKE_ENDPOINT = '/api/apple-revoke';

const CONFIRM_TTL_MS = 30 * 60 * 1000;
const CLOCK_SKEW_MS = 60 * 1000;
const REVOKE_TIMEOUT_MS = 20 * 1000;
const CHECK_TIMEOUT_MS = 8 * 1000;

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/**
 * 세션 표지: access token의 SHA-256 앞 16자리(토큰 원문은 남기지 않아요).
 * 확인을 시작할 때의 세션과 돌아온 세션이 다른지(= Apple로 새로 로그인했는지) 비교하는 데만 써요.
 */
export async function appleSessionTag(accessToken: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(accessToken));
  return Array.from(new Uint8Array(digest).slice(0, 8), (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Apple 확인을 시작했다고 남겨요 (같은 탭·앱 WebView가 /auth 로 돌아와요). session: 시작할 때 세션의 appleSessionTag */
export function markAppleConfirm(uid: string, session: string, now: Date = getNow()): boolean {
  try {
    const store = storage();
    if (!store || !uid || !session) return false;
    store.setItem(APPLE_CONFIRM_KEY, JSON.stringify({ uid, at: now.getTime(), session }));
    return true;
  } catch {
    return false;
  }
}

/** 남긴 확인 시작 기록. 없거나 30분이 지났거나 읽을 수 없으면 null(지난 것은 지워요). session이 null이면 옛 모양 표시예요. */
export function readAppleConfirm(now: Date = getNow()): { uid: string; session: string | null } | null {
  const store = storage();
  if (!store) return null;
  let raw: string | null;
  try {
    raw = store.getItem(APPLE_CONFIRM_KEY);
  } catch {
    return null;
  }
  if (!raw) return null;
  try {
    const value = JSON.parse(raw) as { uid?: unknown; at?: unknown; session?: unknown };
    const age = typeof value.at === 'number' ? now.getTime() - value.at : Number.NaN;
    if (typeof value.uid === 'string' && value.uid && age >= -CLOCK_SKEW_MS && age <= CONFIRM_TTL_MS) {
      return { uid: value.uid, session: typeof value.session === 'string' && value.session ? value.session : null };
    }
  } catch {
    /* 아래에서 지워요 */
  }
  clearAppleConfirm();
  return null;
}

export function clearAppleConfirm(): void {
  try {
    storage()?.removeItem(APPLE_CONFIRM_KEY);
  } catch {
    /* 못 지워도 30분 뒤에는 읽지 않아요 */
  }
}

/**
 * 서버에 Apple 철회 설정이 있는지(GET /api/apple-revoke → { configured }). 설정이 없으면 화면이 Apple 확인 단계를 숨겨요.
 * 읽지 못하면(네트워크, 개발 서버처럼 서버 함수가 없음) null → 화면은 지금처럼 단계를 보여 줘요.
 */
export async function fetchAppleRevokeConfigured(fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<boolean | null> {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), CHECK_TIMEOUT_MS) : null;
  try {
    const response = await fetchImpl(APPLE_REVOKE_ENDPOINT, { method: 'GET', credentials: 'omit', cache: 'no-store', signal: controller?.signal });
    if (!response.ok) return null;
    const body = (await response.json()) as { configured?: unknown } | null;
    return typeof body?.configured === 'boolean' ? body.configured : null;
  } catch {
    return null;
  } finally {
    if (timer) clearTimeout(timer);
  }
}

export type AppleRevokeProof = { authorizationCode: string } | { refreshToken: string };
export type AppleRevokeOutcome = 'revoked' | 'failed';

/** 서버 함수에 철회를 부탁해요. 예외를 던지지 않아요. 실패 이유는 화면에 따로 보여 주지 않고 'failed' 하나로 묶어요. */
export async function requestAppleRevoke(accessToken: string, proof: AppleRevokeProof, fetchImpl: typeof fetch = (input, init) => fetch(input, init)): Promise<AppleRevokeOutcome> {
  const controller = typeof AbortController === 'undefined' ? null : new AbortController();
  const timer = controller ? setTimeout(() => controller.abort(), REVOKE_TIMEOUT_MS) : null;
  try {
    const response = await fetchImpl(APPLE_REVOKE_ENDPOINT, {
      method: 'POST',
      headers: { Authorization: `Bearer ${accessToken}`, 'Content-Type': 'application/json' },
      body: JSON.stringify(proof),
      credentials: 'omit',
      cache: 'no-store',
      signal: controller?.signal,
    });
    if (!response.ok) return 'failed';
    const body = (await response.json()) as { ok?: unknown } | null;
    return body?.ok === true ? 'revoked' : 'failed';
  } catch {
    return 'failed';
  } finally {
    if (timer) clearTimeout(timer);
  }
}
