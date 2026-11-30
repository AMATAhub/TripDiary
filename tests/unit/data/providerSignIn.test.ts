/**
 * 외부 계정 로그인(signInWithProvider)과 보여 줄 방법(availableProviders).
 * - 브라우저: Supabase OAuth로 페이지 이동, /auth 로 돌아와요 (예전 구글 로그인과 같은 모양)
 * - 앱(시스템 인증 창 기능): 주소만 만들고(skipBrowserRedirect) 앱에 열어 달라고 해요
 * - 아이폰 앱 + Apple: 앱의 Apple 로그인 창 → nonce를 붙여 signInWithIdToken
 * 이메일·비밀번호 함수는 없어요(2026-11-30 소유자 결정).
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { receiveBridgeMessage, resetBridgeForTests } from '@/platform/native/bridge';
import { sha256Hex } from '@/platform/native/auth';
import { LOGIN_RETURN_KEY } from '@/data/supabase/loginFlow';

const signInWithOAuth = vi.fn();
const signInWithIdToken = vi.fn();
const updateUser = vi.fn();
let configured = true;
const SUPABASE = 'https://abc.supabase.co';

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => configured, getCloudConfig: () => (configured ? { url: SUPABASE, anonKey: 'anon' } : null) };
});
vi.mock('@/data/supabase/client', () => ({
  getSupabase: () => Promise.resolve({ auth: { signInWithOAuth, signInWithIdToken, updateUser } }),
  isSupabaseLoaded: () => true,
}));

const auth = await import('@/data/supabase/auth');
const { signInWithProvider, availableProviders } = auth;

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;
let posted: Record<string, unknown>[] = [];

function installApp(platform: 'ios' | 'android', capabilities: string[], authRedirect = 'tripdiary://auth') {
  win.TripDiaryApp = { bridge: 1, platform, capabilities, authRedirect };
  win.ReactNativeWebView = { postMessage: (text: string) => posted.push(JSON.parse(text) as Record<string, unknown>) };
}

const authorizeUrl = (provider: string, redirect = 'tripdiary://auth') => `${SUPABASE}/auth/v1/authorize?provider=${provider}&redirect_to=${encodeURIComponent(redirect)}&code_challenge=c&code_challenge_method=s256`;
const ID_TOKEN = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

beforeEach(() => {
  configured = true;
  posted = [];
  signInWithOAuth.mockReset();
  signInWithIdToken.mockReset();
  updateUser.mockReset();
  resetBridgeForTests();
  localStorage.clear();
});

afterEach(() => {
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
  resetBridgeForTests();
});

describe('이메일·비밀번호 함수가 없어요', () => {
  it.each(['signUp', 'signIn', 'requestPasswordReset', 'updatePassword', 'validateEmail', 'validatePassword', 'signInWithGoogle'])('%s', (name) => {
    expect(name in auth).toBe(false);
  });

  it('로그아웃과 탈퇴는 그대로 있어요', () => {
    expect(typeof auth.signOut).toBe('function');
    expect(typeof auth.deleteAccount).toBe('function');
  });
});

describe('availableProviders', () => {
  it('웹: 카카오·구글·Apple', () => {
    expect(availableProviders()).toEqual(['kakao', 'google', 'apple']);
  });

  it('아이폰 앱: 카카오·구글·Apple', () => {
    installApp('ios', ['auth.openExternal_v1', 'auth.appleNative_v1']);
    expect(availableProviders()).toEqual(['kakao', 'google', 'apple']);
  });

  it('안드로이드 앱: 카카오·구글 (Apple 숨김)', () => {
    installApp('android', ['auth.openExternal_v1']);
    expect(availableProviders()).toEqual(['kakao', 'google']);
  });
});

describe('signInWithProvider: 브라우저', () => {
  it.each(['google', 'kakao', 'apple'] as const)('%s: 제공자로 넘기고 이 사이트의 /auth 로 돌아오게 해요', async (provider) => {
    signInWithOAuth.mockResolvedValue({ data: { provider, url: authorizeUrl(provider, `${window.location.origin}/auth`) }, error: null });
    const result = await signInWithProvider(provider);
    expect(result).toMatchObject({ ok: true, redirecting: true });
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider, options: { redirectTo: `${window.location.origin}/auth` } });
  });

  it('서버가 거절하면 해요체 오류 문장을 돌려줘요 (서버 원문은 쓰지 않아요)', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: null }, error: Object.assign(new Error('Unsupported provider'), { status: 400, code: 'validation_failed' }) });
    const result = await signInWithProvider('google');
    expect(result).toEqual({ ok: false, error: '구글로 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
  });

  it('꺼진 제공자는 다른 방법을 안내해요', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'kakao', url: null }, error: Object.assign(new Error('Provider is not enabled'), { status: 400, code: 'provider_disabled' }) });
    const result = await signInWithProvider('kakao');
    expect(result).toEqual({ ok: false, error: '지금은 카카오로 로그인할 수 없어요. 다른 방법으로 로그인해 주세요.' });
  });

  it('돌아갈 경로를 주면 같은 사이트 경로만 기억해요', async () => {
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: 'x' }, error: null });
    await signInWithProvider('google', { returnTo: '/plan?trip=t1' });
    expect(JSON.parse(localStorage.getItem(LOGIN_RETURN_KEY) ?? '{}').path).toBe('/plan?trip=t1');
    await signInWithProvider('google', { returnTo: '//evil.com' });
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toBeNull();
  });

  it('클라우드가 없는 빌드에서는 서버를 부르지 않아요', async () => {
    configured = false;
    const result = await signInWithProvider('google');
    expect(result.ok).toBe(false);
    expect(signInWithOAuth).not.toHaveBeenCalled();
  });

  it('모르는 제공자 값은 서버를 부르지 않아요', async () => {
    const result = await signInWithProvider('github' as never);
    expect(result.ok).toBe(false);
    expect(signInWithOAuth).not.toHaveBeenCalled();
  });
});

describe('signInWithProvider: 앱 (시스템 인증 창)', () => {
  it('안드로이드 + 구글: 주소만 만들어 앱에 열어 달라고 하고, 앱이 ok면 이동을 기다려요', async () => {
    installApp('android', ['auth.openExternal_v1']);
    const url = authorizeUrl('google');
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url }, error: null });
    const pending = signInWithProvider('google');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: 'tripdiary://auth', skipBrowserRedirect: true } });
    expect(posted[0]).toMatchObject({ type: 'auth.openExternal_v1', url });
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true });
    await expect(pending).resolves.toMatchObject({ ok: true, redirecting: true });
  });

  it('테스트 앱은 자기 복귀 주소(tripdiary-test://auth)를 써요', async () => {
    installApp('ios', ['auth.openExternal_v1'], 'tripdiary-test://auth');
    signInWithOAuth.mockResolvedValue({ data: { provider: 'kakao', url: authorizeUrl('kakao', 'tripdiary-test://auth') }, error: null });
    const pending = signInWithProvider('kakao');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'kakao', options: { redirectTo: 'tripdiary-test://auth', skipBrowserRedirect: true } });
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true });
    await expect(pending).resolves.toMatchObject({ ok: true });
  });

  it('사용자가 창을 닫으면 취소 안내(cancelled)', async () => {
    installApp('android', ['auth.openExternal_v1']);
    signInWithOAuth.mockResolvedValue({ data: { provider: 'kakao', url: authorizeUrl('kakao') }, error: null });
    const pending = signInWithProvider('kakao');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: false, reason: 'cancel' });
    await expect(pending).resolves.toEqual({ ok: false, cancelled: true, error: '로그인을 취소했어요. 기기에 저장된 기록은 그대로예요.' });
  });

  it('만든 주소가 우리 Supabase·앱 복귀 주소가 아니면 앱에 넘기지 않아요', async () => {
    installApp('android', ['auth.openExternal_v1']);
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: authorizeUrl('google', 'https://evil.example') }, error: null });
    const result = await signInWithProvider('google');
    expect(result.ok).toBe(false);
    expect(posted).toHaveLength(0);
  });

  it('만든 주소에 PKCE(S256)가 없으면 앱에 넘기지 않아요', async () => {
    installApp('android', ['auth.openExternal_v1']);
    const url = authorizeUrl('google').replace('&code_challenge=c&code_challenge_method=s256', '');
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url }, error: null });
    const result = await signInWithProvider('google');
    expect(result.ok).toBe(false);
    expect(posted).toHaveLength(0);
  });

  it('안드로이드 앱에서는 Apple을 부르지 않아요', async () => {
    installApp('android', ['auth.openExternal_v1']);
    const result = await signInWithProvider('apple');
    expect(result.ok).toBe(false);
    expect(signInWithOAuth).not.toHaveBeenCalled();
    expect(posted).toHaveLength(0);
  });

  it('연결 기능이 없는 옛 앱은 웹 방식으로 돌아가요', async () => {
    installApp('ios', []);
    signInWithOAuth.mockResolvedValue({ data: { provider: 'google', url: 'x' }, error: null });
    await signInWithProvider('google');
    expect(signInWithOAuth).toHaveBeenCalledWith({ provider: 'google', options: { redirectTo: `${window.location.origin}/auth` } });
    expect(posted).toHaveLength(0);
  });
});

describe('signInWithProvider: 아이폰 앱 + Apple 네이티브', () => {
  it('해시한 nonce를 앱에 보내고, 받은 idToken과 원래 nonce로 signInWithIdToken', async () => {
    installApp('ios', ['auth.openExternal_v1', 'auth.appleNative_v1']);
    signInWithIdToken.mockResolvedValue({ data: { session: {} }, error: null });
    updateUser.mockResolvedValue({ data: {}, error: null });
    const pending = signInWithProvider('apple');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]!.type).toBe('auth.appleNative_v1');
    const hashedNonce = String(posted[0]!.hashedNonce);
    expect(hashedNonce).toMatch(/^[0-9a-f]{64}$/);
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, kind: 'apple', idToken: ID_TOKEN, givenName: '지은', familyName: '김' });
    const result = await pending;
    expect(result.ok).toBe(true);
    expect(signInWithOAuth).not.toHaveBeenCalled();
    const call = signInWithIdToken.mock.calls[0]![0] as { provider: string; token: string; nonce: string };
    expect(call.provider).toBe('apple');
    expect(call.token).toBe(ID_TOKEN);
    expect(call.nonce).not.toBe(hashedNonce);
    await expect(sha256Hex(call.nonce)).resolves.toBe(hashedNonce);
    // Apple은 처음에만 이름을 줘서 계정 정보에 남겨요
    expect(updateUser).toHaveBeenCalledWith({ data: { full_name: '김지은', given_name: '지은', family_name: '김' } });
  });

  it('이름이 없으면 계정 정보를 고치지 않아요', async () => {
    installApp('ios', ['auth.openExternal_v1', 'auth.appleNative_v1']);
    signInWithIdToken.mockResolvedValue({ data: { session: {} }, error: null });
    const pending = signInWithProvider('apple');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, idToken: ID_TOKEN });
    await expect(pending).resolves.toMatchObject({ ok: true });
    expect(updateUser).not.toHaveBeenCalled();
  });

  it('Supabase가 토큰을 거절하면 Apple 확인 실패 안내', async () => {
    installApp('ios', ['auth.openExternal_v1', 'auth.appleNative_v1']);
    signInWithIdToken.mockResolvedValue({ data: { session: null }, error: Object.assign(new Error('nonce mismatch'), { status: 400, code: 'bad_jwt' }) });
    const pending = signInWithProvider('apple');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: true, idToken: ID_TOKEN });
    await expect(pending).resolves.toEqual({ ok: false, error: 'Apple 로그인을 확인하지 못했어요. 다시 시도해 주세요.' });
  });

  it('Apple 창에서 취소하면 서버를 부르지 않아요', async () => {
    installApp('ios', ['auth.openExternal_v1', 'auth.appleNative_v1']);
    const pending = signInWithProvider('apple');
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    receiveBridgeMessage({ type: 'auth.result_v1', id: posted[0]!.id, ok: false, reason: 'cancel' });
    await expect(pending).resolves.toMatchObject({ ok: false, cancelled: true });
    expect(signInWithIdToken).not.toHaveBeenCalled();
  });
});
