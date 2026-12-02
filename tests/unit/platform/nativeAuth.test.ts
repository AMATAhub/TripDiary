/**
 * 앱 안 로그인 (src/platform/native/auth.ts): 제공자 목록, 로그인 경로 고르기, nonce 해시,
 * 시스템 인증 창 열기(auth.openExternal_v1)와 Apple 네이티브 로그인(auth.appleNative_v1) 메시지.
 */
import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { type NativeAppInfo, receiveBridgeMessage, resetBridgeForTests } from '@/platform/native/bridge';
import {
  APPLE_CODE,
  APPLE_NATIVE,
  AUTH_RESULT,
  OPEN_EXTERNAL,
  appleConfirmRoute,
  appleNativeSignIn,
  createNonce,
  isAuthorizeUrl,
  openExternalAuth,
  providersFor,
  sha256Hex,
  signInRoute,
} from '@/platform/native/auth';

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;

const ios: NativeAppInfo = { bridge: 1, platform: 'ios', capabilities: [OPEN_EXTERNAL, APPLE_NATIVE], authRedirect: 'tripdiary://auth' };
const android: NativeAppInfo = { bridge: 1, platform: 'android', capabilities: [OPEN_EXTERNAL], authRedirect: 'tripdiary://auth' };
const oldShell: NativeAppInfo = { bridge: 1, platform: 'ios', capabilities: [], authRedirect: 'tripdiary://auth' };

let posted: Record<string, unknown>[] = [];

function installApp(info: NativeAppInfo) {
  win.TripDiaryApp = info;
  win.ReactNativeWebView = { postMessage: (text: string) => posted.push(JSON.parse(text) as Record<string, unknown>) };
}

function reply(message: Record<string, unknown>) {
  return receiveBridgeMessage({ type: AUTH_RESULT, id: posted.at(-1)!.id, ...message });
}

beforeEach(() => {
  posted = [];
  resetBridgeForTests();
});

afterEach(() => {
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
  delete win.TripDiaryBridge;
  resetBridgeForTests();
});

describe('providersFor: 보여 줄 로그인 방법 (소유자 결정 2026-11-30)', () => {
  it('웹과 아이폰 앱은 카카오·구글·Apple, 안드로이드 앱은 Apple을 숨겨요', () => {
    expect(providersFor(null)).toEqual(['kakao', 'google', 'apple']);
    expect(providersFor(ios)).toEqual(['kakao', 'google', 'apple']);
    expect(providersFor(android)).toEqual(['kakao', 'google']);
  });
});

describe('signInRoute: 로그인 경로 고르기', () => {
  it('브라우저에서는 모두 페이지 이동(web-redirect)', () => {
    for (const provider of ['kakao', 'google', 'apple'] as const) expect(signInRoute(provider, null)).toBe('web-redirect');
  });

  it('아이폰 앱: Apple은 네이티브, 카카오·구글은 시스템 인증 창', () => {
    expect(signInRoute('apple', ios)).toBe('app-apple-native');
    expect(signInRoute('kakao', ios)).toBe('app-external');
    expect(signInRoute('google', ios)).toBe('app-external');
  });

  it('안드로이드 앱: 카카오·구글은 시스템 인증 창 (Apple 네이티브 기능이 있다고 해도 쓰지 않아요)', () => {
    expect(signInRoute('kakao', android)).toBe('app-external');
    expect(signInRoute('google', android)).toBe('app-external');
    expect(signInRoute('apple', { ...android, capabilities: [OPEN_EXTERNAL, APPLE_NATIVE] })).toBe('app-external');
  });

  it('아이폰 앱이 Apple 네이티브를 모르면 Apple도 시스템 인증 창으로', () => {
    expect(signInRoute('apple', { ...ios, capabilities: [OPEN_EXTERNAL] })).toBe('app-external');
  });

  it('연결 기능이 없는 옛 앱은 웹 방식으로 돌아가요', () => {
    expect(signInRoute('google', oldShell)).toBe('web-redirect');
    expect(signInRoute('apple', oldShell)).toBe('web-redirect');
  });
});

describe('nonce', () => {
  it('createNonce는 매번 다른 64자리 16진수예요', () => {
    const a = createNonce();
    const b = createNonce();
    expect(a).toMatch(/^[0-9a-f]{64}$/);
    expect(a).not.toBe(b);
  });

  it('sha256Hex는 알려진 값과 같아요 (Apple에는 해시, Supabase에는 원래 값)', async () => {
    await expect(sha256Hex('abc')).resolves.toBe('ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad');
    await expect(sha256Hex('')).resolves.toBe('e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855');
  });
});

describe('isAuthorizeUrl: 앱에 넘길 로그인 주소 확인 (앱도 같은 검사를 해요)', () => {
  const base = 'https://abc.supabase.co';
  const good = `${base}/auth/v1/authorize?provider=kakao&redirect_to=${encodeURIComponent('tripdiary://auth')}&code_challenge=x&code_challenge_method=s256`;

  it('우리 Supabase의 authorize 주소이고 앱 복귀 주소로 돌아오면 통과', () => {
    expect(isAuthorizeUrl(good, base, 'tripdiary://auth')).toBe(true);
  });

  it('PKCE 방식은 대소문자를 가리지 않아요(S256·s256)', () => {
    expect(isAuthorizeUrl(good.replace('method=s256', 'method=S256'), base, 'tripdiary://auth')).toBe(true);
  });

  it.each([
    ['http', good.replace('https:', 'http:')],
    ['다른 host', good.replace('abc.supabase.co', 'evil.supabase.co')],
    ['다른 경로', good.replace('/auth/v1/authorize', '/auth/v1/token')],
    ['다른 복귀 주소', good.replace(encodeURIComponent('tripdiary://auth'), encodeURIComponent('https://evil.example'))],
    ['복귀 주소 없음', `${base}/auth/v1/authorize?provider=kakao`],
    ['모르는 제공자', good.replace('provider=kakao', 'provider=github')],
    ['PKCE 확인 값 없음', good.replace('&code_challenge=x', '')],
    ['PKCE 확인 값 빈칸', good.replace('code_challenge=x', 'code_challenge=')],
    ['PKCE 방식 없음', good.replace('&code_challenge_method=s256', '')],
    ['PKCE 방식 plain', good.replace('method=s256', 'method=plain')],
    ['PKCE 확인 값 두 번', `${good}&code_challenge=y`],
    ['PKCE 방식 두 번', `${good}&code_challenge_method=plain`],
    ['주소가 아님', 'not a url'],
  ])('%s이면 거절', (_name, url) => {
    expect(isAuthorizeUrl(url, base, 'tripdiary://auth')).toBe(false);
  });
});

describe('openExternalAuth', () => {
  const url = 'https://abc.supabase.co/auth/v1/authorize?provider=google&redirect_to=tripdiary%3A%2F%2Fauth';

  it('앱이 없으면 unavailable', async () => {
    await expect(openExternalAuth(url)).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('auth.openExternal_v1 {id, url}를 보내고 ok 응답이면 성공(곧 앱이 /auth?code=로 이동해요)', async () => {
    installApp(ios);
    const pending = openExternalAuth(url);
    expect(posted[0]).toMatchObject({ type: OPEN_EXTERNAL, url });
    expect(Object.keys(posted[0]!).sort()).toEqual(['id', 'type', 'url']);
    reply({ ok: true });
    await expect(pending).resolves.toEqual({ ok: true });
  });

  it.each(['cancel', 'error', 'busy', 'invalid'] as const)('앱의 실패 이유 %s를 돌려줘요', async (reason) => {
    installApp(android);
    const pending = openExternalAuth(url);
    reply({ ok: false, reason });
    await expect(pending).resolves.toEqual({ ok: false, reason });
  });

  it('https 주소가 아니면 보내지 않고 invalid', async () => {
    installApp(ios);
    await expect(openExternalAuth('javascript:alert(1)')).resolves.toEqual({ ok: false, reason: 'invalid' });
    await expect(openExternalAuth('http://abc.supabase.co/auth/v1/authorize')).resolves.toEqual({ ok: false, reason: 'invalid' });
    expect(posted).toHaveLength(0);
  });
});

describe('appleNativeSignIn', () => {
  const hashed = 'a'.repeat(64);
  const idToken = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';

  it('아이폰 앱이 아니면 unavailable', async () => {
    installApp(android);
    await expect(appleNativeSignIn(hashed)).resolves.toEqual({ ok: false, reason: 'unavailable' });
  });

  it('auth.appleNative_v1 {id, hashedNonce}를 보내고 idToken·이름을 받아요', async () => {
    installApp(ios);
    const pending = appleNativeSignIn(hashed);
    expect(posted[0]).toMatchObject({ type: APPLE_NATIVE, hashedNonce: hashed });
    expect(Object.keys(posted[0]!).sort()).toEqual(['hashedNonce', 'id', 'type']);
    reply({ ok: true, kind: 'apple', idToken, givenName: ' 지은 ', familyName: '김' });
    await expect(pending).resolves.toEqual({ ok: true, credential: { idToken, givenName: '지은', familyName: '김' } });
  });

  it('이름이 없거나 비어 있으면 빼요', async () => {
    installApp(ios);
    const pending = appleNativeSignIn(hashed);
    reply({ ok: true, idToken, givenName: '', familyName: null });
    await expect(pending).resolves.toEqual({ ok: true, credential: { idToken } });
  });

  it.each([
    ['토큰 없음', { ok: true }],
    ['토큰이 JWT 모양이 아님', { ok: true, idToken: 'abc' }],
    ['다른 종류', { ok: true, kind: 'google', idToken }],
  ])('%s이면 error', async (_name, message) => {
    installApp(ios);
    const pending = appleNativeSignIn(hashed);
    reply(message);
    await expect(pending).resolves.toEqual({ ok: false, reason: 'error' });
  });

  it('해시 모양이 틀리면 보내지 않고 invalid', async () => {
    installApp(ios);
    await expect(appleNativeSignIn('raw-nonce')).resolves.toEqual({ ok: false, reason: 'invalid' });
    expect(posted).toHaveLength(0);
  });

  it('사용자가 취소하면 cancel', async () => {
    installApp(ios);
    const pending = appleNativeSignIn(hashed);
    reply({ ok: false, reason: 'cancel' });
    await expect(pending).resolves.toEqual({ ok: false, reason: 'cancel' });
  });
});

describe('회원탈퇴 전 Apple 확인 (Apple 연결 끊기, 2026-12-02 추가만)', () => {
  const hashed = 'b'.repeat(64);
  const idToken = 'eyJhbGciOiJSUzI1NiJ9.eyJzdWIiOiIxIn0.c2lnbmF0dXJl';
  const iosWithCode: NativeAppInfo = { ...ios, capabilities: [OPEN_EXTERNAL, APPLE_NATIVE, APPLE_CODE] };

  it('기능 이름은 auth.appleCode_v1', () => {
    expect(APPLE_CODE).toBe('auth.appleCode_v1');
  });

  it('appleConfirmRoute: code를 아는 아이폰 앱만 네이티브, 옛 아이폰 앱·안드로이드는 시스템 인증 창, 브라우저·옛 껍데기는 페이지 이동', () => {
    expect(appleConfirmRoute(iosWithCode)).toBe('app-apple-native');
    expect(appleConfirmRoute(ios)).toBe('app-external');
    expect(appleConfirmRoute(android)).toBe('app-external');
    expect(appleConfirmRoute({ ...android, capabilities: [OPEN_EXTERNAL, APPLE_NATIVE, APPLE_CODE] })).toBe('app-external');
    expect(appleConfirmRoute(null)).toBe('web-redirect');
    expect(appleConfirmRoute(oldShell)).toBe('web-redirect');
  });

  it('withCode면 요청에 withCode: true를 담고, 응답의 authorizationCode를 받아요', async () => {
    installApp(iosWithCode);
    const pending = appleNativeSignIn(hashed, { withCode: true });
    expect(posted[0]).toMatchObject({ type: APPLE_NATIVE, hashedNonce: hashed, withCode: true });
    reply({ ok: true, kind: 'apple', idToken, authorizationCode: 'c1234567890.0.abcd.EFGH' });
    await expect(pending).resolves.toEqual({ ok: true, credential: { idToken, authorizationCode: 'c1234567890.0.abcd.EFGH' } });
  });

  it('로그인(withCode 없음)은 예전 모양 그대로예요', async () => {
    installApp(iosWithCode);
    void appleNativeSignIn(hashed);
    expect(Object.keys(posted[0]!).sort()).toEqual(['hashedNonce', 'id', 'type']);
  });

  it.each([
    ['공백', 'has space code'],
    ['너무 짧음', 'abc'],
    ['문자열 아님', 12345678],
  ])('authorizationCode 모양이 틀리면(%s) 빼요', async (_label, authorizationCode) => {
    installApp(iosWithCode);
    const pending = appleNativeSignIn(hashed, { withCode: true });
    reply({ ok: true, kind: 'apple', idToken, authorizationCode });
    await expect(pending).resolves.toEqual({ ok: true, credential: { idToken } });
  });
});
