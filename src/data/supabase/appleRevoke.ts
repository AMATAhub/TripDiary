/**
 * 회원탈퇴 때 Apple 연결 끊기 (웹 쪽). App Store 심사 지침 5.1.1(v): Sign in with Apple을 쓰면 탈퇴 때 Apple 토큰을 철회해요.
 *
 * - 서버 함수 POST /api/apple-revoke (api/apple-revoke.ts)가 비밀 키로 Apple에 철회를 요청해요. 웹은 값만 넘겨요.
 *   - 아이폰 앱: Apple 로그인 창에서 막 받은 authorizationCode
 *   - 웹·안드로이드 앱·옛 iOS 앱: Supabase Apple 로그인으로 한 번 더 확인한 세션의 provider_refresh_token
 * - 페이지를 떠났다 돌아오는 확인(웹)은 이 기기에 "누가 언제 확인을 시작했는지"를 30분 남겨요(APPLE_CONFIRM_KEY).
 *   돌아온 세션이 다른 사용자면 탈퇴를 이어가지 않아요.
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

function storage(): Storage | null {
  try {
    return typeof window === 'undefined' ? null : window.localStorage;
  } catch {
    return null;
  }
}

/** Apple 확인을 시작했다고 남겨요 (같은 탭·앱 WebView가 /auth 로 돌아와요) */
export function markAppleConfirm(uid: string, now: Date = getNow()): boolean {
  try {
    const store = storage();
    if (!store || !uid) return false;
    store.setItem(APPLE_CONFIRM_KEY, JSON.stringify({ uid, at: now.getTime() }));
    return true;
  } catch {
    return false;
  }
}

/** 남긴 확인 시작 기록. 없거나 30분이 지났거나 읽을 수 없으면 null(지난 것은 지워요). */
export function readAppleConfirm(now: Date = getNow()): { uid: string } | null {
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
    const value = JSON.parse(raw) as { uid?: unknown; at?: unknown };
    const age = typeof value.at === 'number' ? now.getTime() - value.at : Number.NaN;
    if (typeof value.uid === 'string' && value.uid && age >= -CLOCK_SKEW_MS && age <= CONFIRM_TTL_MS) return { uid: value.uid };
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
