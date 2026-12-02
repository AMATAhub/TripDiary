/**
 * 회원탈퇴 때 Apple 연결 끊기 (src/data/supabase/auth.ts·appleRevoke.ts).
 * - confirmAppleForDeletion: 아이폰 앱은 Apple 로그인 창의 authorizationCode, 브라우저는 Supabase Apple 로그인으로 이동(시작 기록만 남겨요)
 * - appleConfirmState: 돌아온 세션이 같은 사용자이고 provider_refresh_token이 있으면 ready, 다른 사용자면 mismatch
 * - deleteAccount({ revokeApple }): 철회 시도 → delete_my_account 순서. 철회가 실패해도 탈퇴는 이어가요.
 * 서버(/api/apple-revoke)는 가짜 fetch예요.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { receiveBridgeMessage, resetBridgeForTests } from '@/platform/native/bridge';
import { APPLE_CODE, APPLE_NATIVE, AUTH_RESULT, OPEN_EXTERNAL } from '@/platform/native/auth';
import { LOGIN_RETURN_KEY } from '@/data/supabase/loginFlow';
import { APPLE_CONFIRM_KEY, APPLE_REVOKE_ENDPOINT, appleSessionTag, fetchAppleRevokeConfigured, markAppleConfirm, readAppleConfirm, requestAppleRevoke } from '@/data/supabase/appleRevoke';

const SUPABASE = 'https://abc.supabase.co';
const order: string[] = [];
let session: Record<string, unknown> | null = null;
let refreshFails = false;

const signInWithOAuth = vi.fn();
const client = {
  auth: {
    getUser: vi.fn(async () => ({ data: { user: session ? (session.user as Record<string, unknown>) : null } })),
    getSession: vi.fn(async () => ({ data: { session } })),
    onAuthStateChange: vi.fn(),
    signInWithOAuth,
    signOut: vi.fn(async () => ({ error: null })),
    /** 다시 받은 세션에는 provider 토큰이 없어요(Supabase refresh_token 응답) */
    refreshSession: vi.fn(async () => {
      order.push('refreshSession');
      if (refreshFails) throw new Error('offline');
      if (session) session = Object.fromEntries(Object.entries(session).filter(([key]) => key !== 'provider_refresh_token' && key !== 'provider_token'));
      return { data: { session }, error: null };
    }),
  },
  storage: { from: () => ({ list: vi.fn(async () => ({ data: [], error: null })), remove: vi.fn(async () => ({ error: null })) }) },
  rpc: vi.fn(async (name: string) => {
    order.push(`rpc:${name}`);
    return name === 'remaining_photo_objects' ? { data: 0, error: null } : { data: null, error: null };
  }),
};

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => true, getCloudConfig: () => ({ url: SUPABASE, anonKey: 'anon' }) };
});
vi.mock('@/data/supabase/client', () => ({ getSupabase: () => Promise.resolve(client), isSupabaseLoaded: () => true }));

const auth = await import('@/data/supabase/auth');

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;
let posted: Record<string, unknown>[] = [];
let revokeReply: { status: number; body?: unknown } | 'throw' = { status: 200, body: { ok: true } };
const fetchMock = vi.fn(async (url: string, init: RequestInit) => {
  order.push(`fetch:${url}`);
  if (revokeReply === 'throw') throw new Error('offline');
  void init;
  return new Response(JSON.stringify(revokeReply.body ?? {}), { status: revokeReply.status });
});

const signedIn = (uid: string, extra: Record<string, unknown> = {}) => {
  session = { access_token: `access-${uid}`, user: { id: uid }, ...extra };
};
/** Apple 확인을 시작할 때의 세션(old-<uid>)으로 표시를 남겨요. signedIn()의 세션(access-<uid>)은 그 뒤에 새로 받은 세션이에요. */
const markBefore = async (uid: string, at?: Date) => markAppleConfirm(uid, await appleSessionTag(`old-${uid}`), at);

beforeEach(() => {
  order.length = 0;
  posted = [];
  session = null;
  refreshFails = false;
  revokeReply = { status: 200, body: { ok: true } };
  signInWithOAuth.mockReset();
  fetchMock.mockClear();
  vi.stubGlobal('fetch', fetchMock);
  localStorage.clear();
  resetBridgeForTests();
  auth.cancelAppleConfirm();
  client.auth.refreshSession.mockClear();
});

afterEach(() => {
  vi.unstubAllGlobals();
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
  resetBridgeForTests();
});

function installIos(capabilities = [OPEN_EXTERNAL, APPLE_NATIVE, APPLE_CODE]) {
  win.TripDiaryApp = { bridge: 1, platform: 'ios', capabilities, authRedirect: 'tripdiary://auth' };
  win.ReactNativeWebView = { postMessage: (text: string) => posted.push(JSON.parse(text) as Record<string, unknown>) };
}

const lastBody = () => JSON.parse(String(fetchMock.mock.calls.at(-1)![1].body)) as Record<string, unknown>;
const lastHeaders = () => new Headers(fetchMock.mock.calls.at(-1)![1].headers);

describe('시작 기록 (appleRevoke.ts)', () => {
  it('30분 안에만 읽고, 지나면 지워요. 토큰은 남기지 않아요', () => {
    const start = new Date('2026-12-02T10:00:00Z');
    markAppleConfirm('u1', 'tag-1', start);
    expect(JSON.parse(localStorage.getItem(APPLE_CONFIRM_KEY)!)).toEqual({ uid: 'u1', at: start.getTime(), session: 'tag-1' });
    expect(readAppleConfirm(new Date('2026-12-02T10:29:00Z'))).toEqual({ uid: 'u1', session: 'tag-1' });
    expect(readAppleConfirm(new Date('2026-12-02T10:31:00Z'))).toBeNull();
    expect(localStorage.getItem(APPLE_CONFIRM_KEY)).toBeNull();
  });

  it('requestAppleRevoke: 사용자 JWT와 값을 서버 함수에 보내고, ok일 때만 revoked', async () => {
    await expect(requestAppleRevoke('jwt', { refreshToken: 'r-token-1234' })).resolves.toBe('revoked');
    expect(fetchMock.mock.calls[0]![0]).toBe(APPLE_REVOKE_ENDPOINT);
    expect(lastHeaders().get('Authorization')).toBe('Bearer jwt');
    expect(lastBody()).toEqual({ refreshToken: 'r-token-1234' });
    revokeReply = { status: 502, body: { ok: false, error: 'apple_failed' } };
    await expect(requestAppleRevoke('jwt', { refreshToken: 'r-token-1234' })).resolves.toBe('failed');
    revokeReply = { status: 200, body: { ok: false } };
    await expect(requestAppleRevoke('jwt', { refreshToken: 'r-token-1234' })).resolves.toBe('failed');
    revokeReply = 'throw';
    await expect(requestAppleRevoke('jwt', { refreshToken: 'r-token-1234' })).resolves.toBe('failed');
  });

  it('appleSessionTag: 같은 토큰이면 같고, 다른 토큰이면 달라요. 토큰 원문은 담지 않아요', async () => {
    const tag = await appleSessionTag('access-token-abc');
    expect(tag).toMatch(/^[0-9a-f]{16}$/);
    expect(await appleSessionTag('access-token-abc')).toBe(tag);
    expect(await appleSessionTag('access-token-abd')).not.toBe(tag);
  });

  it('fetchAppleRevokeConfigured: GET으로 { configured }만 읽어요. 읽지 못하면 null', async () => {
    revokeReply = { status: 200, body: { configured: true } };
    await expect(fetchAppleRevokeConfigured()).resolves.toBe(true);
    expect(fetchMock.mock.calls[0]![0]).toBe(APPLE_REVOKE_ENDPOINT);
    expect(fetchMock.mock.calls[0]![1].method).toBe('GET');
    revokeReply = { status: 200, body: { configured: false } };
    await expect(fetchAppleRevokeConfigured()).resolves.toBe(false);
    revokeReply = { status: 404, body: {} };
    await expect(fetchAppleRevokeConfigured()).resolves.toBeNull();
    revokeReply = { status: 200, body: { ok: true } };
    await expect(fetchAppleRevokeConfigured()).resolves.toBeNull();
    revokeReply = 'throw';
    await expect(fetchAppleRevokeConfigured()).resolves.toBeNull();
  });
});

describe('서버 설정 확인 (auth.appleRevokeAvailable)', () => {
  it('true·false는 한 번만 묻고 기억해요, 읽지 못하면(null) 다음에 다시 물어요', async () => {
    revokeReply = 'throw';
    await expect(auth.appleRevokeAvailable()).resolves.toBeNull();
    revokeReply = { status: 200, body: { configured: false } };
    await expect(auth.appleRevokeAvailable()).resolves.toBe(false);
    revokeReply = { status: 200, body: { configured: true } };
    await expect(auth.appleRevokeAvailable()).resolves.toBe(false);
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });
});

describe('브라우저: Supabase Apple 로그인으로 한 번 더 확인', () => {
  it('시작 기록·돌아올 경로를 남기고 Apple 로그인으로 이동해요', async () => {
    signedIn('u1');
    signInWithOAuth.mockResolvedValue({ data: { url: 'https://abc.supabase.co/auth/v1/authorize?provider=apple' }, error: null });
    const result = await auth.confirmAppleForDeletion();
    expect(result).toMatchObject({ ok: true, redirecting: true });
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'apple', options: { redirectTo: `${window.location.origin}/auth` } });
    expect(readAppleConfirm()).toEqual({ uid: 'u1', session: await appleSessionTag('access-u1') });
    expect(JSON.parse(localStorage.getItem(LOGIN_RETURN_KEY)!).path).toBe('/settings?tab=security');
    expect(auth.isAppleConfirmPending()).toBe(true);
  });

  it('확인을 시작한 뒤 새로 받은 세션일 때만 ready예요', async () => {
    signedIn('u1');
    signInWithOAuth.mockResolvedValue({ data: { url: 'https://abc.supabase.co/auth/v1/authorize?provider=apple' }, error: null });
    await auth.confirmAppleForDeletion();
    signedIn('u1', { access_token: 'access-u1-after-apple', provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('ready');
  });

  it('옛 세션에 남은 provider_refresh_token으로는 ready가 아니에요: none, 표시를 지우고 토큰도 지워요', async () => {
    signedIn('u1', { provider_refresh_token: 'apple-refresh-old' });
    markAppleConfirm('u1', await appleSessionTag('access-u1'));
    await expect(auth.appleConfirmState()).resolves.toBe('none');
    expect(readAppleConfirm()).toBeNull();
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(session?.provider_refresh_token).toBeUndefined();
  });

  it('세션 값이 없는 옛 표시는 ready가 아니에요', async () => {
    localStorage.setItem(APPLE_CONFIRM_KEY, JSON.stringify({ uid: 'u1', at: Date.now() }));
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('none');
  });

  it('옛 세션이면 탈퇴 때도 철회 서버를 부르지 않고 failed, 탈퇴는 이어가요', async () => {
    signedIn('u1', { provider_refresh_token: 'apple-refresh-old' });
    markAppleConfirm('u1', await appleSessionTag('access-u1'));
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'failed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('철회한 뒤 삭제가 실패하면 다시 시도할 때 Apple 확인을 또 하지 않고 revoked로 이어가요', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    client.rpc.mockImplementationOnce(async (name: string) => {
      order.push(`rpc:${name}`);
      return { data: null, error: { message: 'x' } } as never;
    });
    const first = await auth.deleteAccount({ revokeApple: true });
    expect(first).toMatchObject({ ok: false, appleRevoke: 'revoked' });
    const again = await auth.deleteAccount({ revokeApple: true });
    expect(again).toMatchObject({ ok: true, appleRevoke: 'revoked' });
    expect(again.ok && again.message).toContain('Apple 연결도 끊었어요');
    expect(fetchMock).toHaveBeenCalledTimes(1);
  });

  it('철회 기억은 다른 사용자에게 넘어가지 않아요', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    client.rpc.mockImplementationOnce(async () => ({ data: null, error: { message: 'x' } }) as never);
    expect(await auth.deleteAccount({ revokeApple: true })).toMatchObject({ ok: false, appleRevoke: 'revoked' });
    signedIn('u2');
    expect(await auth.deleteAccount({ revokeApple: true })).toMatchObject({ ok: true, appleRevoke: 'failed' });
  });

  it('이동하지 못하면 시작 기록을 지워요', async () => {
    signedIn('u1');
    signInWithOAuth.mockResolvedValue({ data: { url: null }, error: Object.assign(new Error('x'), { status: 500 }) });
    expect((await auth.confirmAppleForDeletion()).ok).toBe(false);
    expect(readAppleConfirm()).toBeNull();
  });

  it('돌아온 세션이 같은 사용자이고 provider_refresh_token이 있으면 ready, 없으면 missing', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('ready');
    signedIn('u1');
    await expect(auth.appleConfirmState()).resolves.toBe('missing');
  });

  it('ready인 동안에는 세션을 다시 받지 않아요(탈퇴 때 써야 해요)', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('ready');
    expect(client.auth.refreshSession).not.toHaveBeenCalled();
    expect(session?.provider_refresh_token).toBe('apple-refresh-1');
  });

  it('다른 계정으로 돌아오면 mismatch이고 기록을 지워요(탈퇴를 이어가지 않아요). 그 세션의 Apple 토큰도 지워요', async () => {
    await markBefore('u1');
    signedIn('u2', { provider_refresh_token: 'apple-refresh-2' });
    await expect(auth.appleConfirmState()).resolves.toBe('mismatch');
    expect(readAppleConfirm()).toBeNull();
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(session?.provider_refresh_token).toBeUndefined();
    await expect(auth.appleConfirmState()).resolves.toBe('none');
  });

  it('확인 중이 아니면 none이고, 세션에 남은 Apple 토큰은 세션을 다시 받아 지워요', async () => {
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('none');
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(session?.provider_refresh_token).toBeUndefined();
    await expect(auth.appleConfirmState()).resolves.toBe('none');
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
  });

  it('30분 확인 표시가 끝나면 none이고 세션을 다시 받아 Apple 토큰을 지워요', async () => {
    await markBefore('u1', new Date(Date.parse('2026-12-02T10:00:00Z')));
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T10:31:00Z'));
    try {
      signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
      await expect(auth.appleConfirmState()).resolves.toBe('none');
    } finally {
      vi.useRealTimers();
    }
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(session?.provider_refresh_token).toBeUndefined();
  });

  it('세션에 Apple 토큰이 없으면 다시 받지 않아요', async () => {
    signedIn('u1');
    await expect(auth.appleConfirmState()).resolves.toBe('none');
    expect(client.auth.refreshSession).not.toHaveBeenCalled();
  });

  it('탈퇴 창을 닫으면(cancelAppleConfirm) 세션을 다시 받아 Apple 토큰을 지워요', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('ready');
    auth.cancelAppleConfirm();
    await vi.waitFor(() => expect(client.auth.refreshSession).toHaveBeenCalledTimes(1));
    expect(session?.provider_refresh_token).toBeUndefined();
    expect(readAppleConfirm()).toBeNull();
  });

  it('세션을 다시 받다가 실패해도 조용히 넘어가요', async () => {
    refreshFails = true;
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    await expect(auth.appleConfirmState()).resolves.toBe('none');
    expect(client.auth.refreshSession).toHaveBeenCalledTimes(1);
    expect(() => auth.cancelAppleConfirm()).not.toThrow();
  });

  it('탈퇴: 철회(refreshToken)를 먼저 부르고 delete_my_account, 성공 문구에 Apple 연결 끊김', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'revoked' });
    expect(result.ok && result.message).toContain('Apple 연결도 끊었어요');
    expect(lastBody()).toEqual({ refreshToken: 'apple-refresh-1' });
    expect(lastHeaders().get('Authorization')).toBe('Bearer access-u1');
    expect(order).toEqual([`fetch:${APPLE_REVOKE_ENDPOINT}`, 'refreshSession', 'rpc:remaining_photo_objects', 'rpc:delete_my_account']);
    expect(readAppleConfirm()).toBeNull();
  });

  it('철회가 실패해도 탈퇴는 이어가고 appleRevoke: failed', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    revokeReply = { status: 502, body: { ok: false, error: 'apple_failed' } };
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'failed' });
    expect(result.ok && result.message).not.toContain('Apple');
    expect(order).toEqual([`fetch:${APPLE_REVOKE_ENDPOINT}`, 'refreshSession', 'rpc:remaining_photo_objects', 'rpc:delete_my_account']);
  });

  it('철회 뒤 세션을 다시 받다가 실패해도 탈퇴는 이어가요', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    refreshFails = true;
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'revoked' });
    expect(order).toEqual([`fetch:${APPLE_REVOKE_ENDPOINT}`, 'refreshSession', 'rpc:remaining_photo_objects', 'rpc:delete_my_account']);
  });

  it('사진을 지우지 못해 탈퇴가 멈춰도 Apple 토큰은 세션에서 지워져 있어요', async () => {
    await markBefore('u1');
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    client.rpc.mockImplementationOnce(async (name: string) => {
      order.push(`rpc:${name}`);
      return { data: null, error: { message: 'x' } } as never;
    });
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result.ok).toBe(false);
    expect(session?.provider_refresh_token).toBeUndefined();
  });

  it('확인 값이 없으면 서버를 부르지 않고 failed, 탈퇴는 이어가요', async () => {
    signedIn('u1', { provider_refresh_token: 'apple-refresh-1' });
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'failed' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('Apple 아닌 탈퇴(revokeApple 없음)는 예전 그대로: 서버를 부르지 않고 appleRevoke 칸도 없어요', async () => {
    signedIn('u1');
    const result = await auth.deleteAccount();
    expect(result).toEqual({ ok: true, message: '탈퇴했어요. 클라우드의 계정과 기록을 모두 지웠어요. 이 기기의 기록은 그대로예요.' });
    expect(fetchMock).not.toHaveBeenCalled();
    expect(order).toEqual(['rpc:remaining_photo_objects', 'rpc:delete_my_account']);
  });
});

describe('아이폰 앱: Apple 로그인 창의 authorizationCode', () => {
  it('withCode로 요청하고, 받은 code로 철회 → 탈퇴', async () => {
    installIos();
    signedIn('u1');
    const pending = auth.confirmAppleForDeletion();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ type: APPLE_NATIVE, withCode: true });
    receiveBridgeMessage({ type: AUTH_RESULT, id: posted[0]!.id, ok: true, kind: 'apple', idToken: 'a.b.c', authorizationCode: 'c0de-value-1234' });
    const confirmed = await pending;
    expect(confirmed).toMatchObject({ ok: true });
    expect(confirmed.ok && confirmed.redirecting).toBeFalsy();
    expect(signInWithOAuth).not.toHaveBeenCalled();
    await expect(auth.appleConfirmState()).resolves.toBe('ready');
    const result = await auth.deleteAccount({ revokeApple: true });
    expect(result).toMatchObject({ ok: true, appleRevoke: 'revoked' });
    expect(lastBody()).toEqual({ authorizationCode: 'c0de-value-1234' });
  });

  it('사용자가 Apple 창을 닫으면 cancelled, 서버를 부르지 않아요', async () => {
    installIos();
    signedIn('u1');
    const pending = auth.confirmAppleForDeletion();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    receiveBridgeMessage({ type: AUTH_RESULT, id: posted[0]!.id, ok: false, reason: 'cancel' });
    expect(await pending).toMatchObject({ ok: false, cancelled: true });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('code를 모르는 옛 아이폰 앱은 시스템 인증 창으로 Supabase Apple 로그인을 열어요', async () => {
    installIos([OPEN_EXTERNAL, APPLE_NATIVE]);
    signedIn('u1');
    signInWithOAuth.mockResolvedValue({ data: { url: `${SUPABASE}/auth/v1/authorize?provider=apple&redirect_to=${encodeURIComponent('tripdiary://auth')}&code_challenge=c&code_challenge_method=s256` }, error: null });
    const pending = auth.confirmAppleForDeletion();
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({ type: OPEN_EXTERNAL });
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'apple', options: { redirectTo: 'tripdiary://auth', skipBrowserRedirect: true } });
    receiveBridgeMessage({ type: AUTH_RESULT, id: posted[0]!.id, ok: true });
    expect(await pending).toMatchObject({ ok: true, redirecting: true });
    expect(readAppleConfirm()).toMatchObject({ uid: 'u1' });
  });
});

describe('Apple 화면에서 취소하고 /auth?error= 로 돌아오면 (initAuth)', () => {
  afterEach(() => window.history.replaceState(null, '', '/'));

  it('확인 표시와 그 돌아갈 경로를 지워요(설정에서 탈퇴 창이 저절로 열리지 않게)', async () => {
    signedIn('u1', { provider_refresh_token: 'apple-refresh-old' });
    markAppleConfirm('u1', await appleSessionTag('access-u1'));
    localStorage.setItem(LOGIN_RETURN_KEY, JSON.stringify({ path: '/settings?tab=security', at: Date.now() }));
    window.history.replaceState(null, '', '/auth?error=access_denied&error_description=user_cancelled');
    vi.resetModules();
    const fresh = await import('@/data/supabase/auth');
    await fresh.initAuth();
    expect(readAppleConfirm()).toBeNull();
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toBeNull();
    expect(fresh.isAppleConfirmPending()).toBe(false);
  });

  it('Apple 확인 중이 아니면 돌아갈 경로는 예전처럼 그대로 둬요', async () => {
    signedIn('u1');
    localStorage.setItem(LOGIN_RETURN_KEY, JSON.stringify({ path: '/trips', at: Date.now() }));
    window.history.replaceState(null, '', '/auth?error=access_denied');
    vi.resetModules();
    const fresh = await import('@/data/supabase/auth');
    await fresh.initAuth();
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).not.toBeNull();
  });
});
