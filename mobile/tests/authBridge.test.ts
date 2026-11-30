import assert from 'node:assert/strict';
import { test } from 'node:test';

import {
  APPLE_NATIVE,
  AUTH_REDIRECTS,
  AUTH_RESULT,
  type AppPlatform,
  type AuthRedirect,
  type BridgeMessage,
  OPEN_EXTERNAL,
  appInfoFor,
  appInfoScript,
  appleReply,
  authPageUrl,
  authRedirectForSchemes,
  capabilitiesFor,
  failReply,
  isAppPageUrl,
  jsonForScript,
  okReply,
  parseAuthRedirect,
  parseBridgeMessage,
  replyScript,
  sessionOutcome,
  validateAuthorizeUrl,
} from '../src/authBridge.ts';

const APP = 'tripdiary-ashy.vercel.app';
const PROD = 'tripdiary://auth';
const TEST = 'tripdiary-test://auth';
const SB = 'https://abcdefghijklmnopqrst.supabase.co/auth/v1/authorize';
const ENC_PROD = encodeURIComponent(PROD);
const ENC_TEST = encodeURIComponent(TEST);
const CHALLENGE = '&code_challenge=Zx-9_abc&code_challenge_method=s256';

// ───────────── 계약 값 (웹 src/platform/native/{bridge,auth}.ts와 같아야 해요) ─────────────

test('복귀 주소는 웹 NATIVE_AUTH_REDIRECTS와 같아요', () => {
  assert.deepEqual([AUTH_REDIRECTS.prod, AUTH_REDIRECTS.test], ['tripdiary://auth', 'tripdiary-test://auth']);
  assert.equal(OPEN_EXTERNAL, 'auth.openExternal_v1');
  assert.equal(APPLE_NATIVE, 'auth.appleNative_v1');
  assert.equal(AUTH_RESULT, 'auth.result_v1');
});

const schemeRows: [name: string, schemes: string[], expected: string | null][] = [
  ['운영 앱', ['tripdiary'], PROD],
  ['운영 앱 + 개발 클라이언트 scheme', ['tripdiary', 'exp+tripdiary', 'com.amatacompany.tripdiary'], PROD],
  ['테스트 앱', ['tripdiary-test'], TEST],
  ['테스트 앱 + 패키지 scheme', ['tripdiary-test', 'com.amatacompany.tripdiary.test'], TEST],
  ['scheme 없음', [], null],
  ['모르는 scheme', ['exp', 'other'], null],
];
for (const [name, schemes, expected] of schemeRows) {
  test(`복귀 주소 고르기: ${name}`, () => assert.equal(authRedirectForSchemes(schemes), expected));
}

test('기능 목록: iOS는 Apple 포함, 안드로이드는 시스템 인증 창만', () => {
  assert.deepEqual(capabilitiesFor('ios'), ['auth.openExternal_v1', 'auth.appleNative_v1']);
  assert.deepEqual(capabilitiesFor('android'), ['auth.openExternal_v1']);
  assert.deepEqual(appInfoFor('android', TEST), { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: TEST });
});

// ───────────── 넣는 코드 (가짜 window·location에서 실행) ─────────────

type FakeWindow = Record<string, unknown>;

function run(script: string, win: FakeWindow, href: string): unknown {
  const url = new URL(href);
  const location = { protocol: url.protocol, host: url.host, href };
  return new Function('window', 'location', script)(win, location);
}

test('앱 정보 코드: 앱 host https 화면에 고정 값을 넣어요', () => {
  const win: FakeWindow = {};
  run(appInfoScript(appInfoFor('ios', PROD), APP), win, 'https://tripdiary-ashy.vercel.app/auth?x=1');
  const info = win.TripDiaryApp as { bridge: number; platform: string; capabilities: string[]; authRedirect: string };
  assert.deepEqual(JSON.parse(JSON.stringify(info)), { bridge: 1, platform: 'ios', capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1'], authRedirect: PROD });
  assert.equal(Object.isFrozen(info), true);
  assert.equal(Object.isFrozen(info.capabilities), true);
  assert.equal(Array.isArray(info.capabilities), true);
  // 고정이라 페이지가 바꿀 수 없고, 두 번 넣어도 오류 없이 그대로예요
  assert.equal(Reflect.set(win, 'TripDiaryApp', { bridge: 9 }), false);
  run(appInfoScript(appInfoFor('android', TEST), APP), win, 'https://tripdiary-ashy.vercel.app/');
  assert.equal((win.TripDiaryApp as { platform: string }).platform, 'ios');
});

const pageRows: [name: string, href: string][] = [
  ['다른 사이트', 'https://evil.example/'],
  ['같은 host http', 'http://tripdiary-ashy.vercel.app/'],
  ['하위 host', 'https://x.tripdiary-ashy.vercel.app/'],
  ['다른 포트', 'https://tripdiary-ashy.vercel.app:8443/'],
  ['about:blank', 'about:blank'],
];
for (const [name, href] of pageRows) {
  test(`앱 정보 코드: ${name}에는 넣지 않아요`, () => {
    const win: FakeWindow = {};
    run(appInfoScript(appInfoFor('ios', PROD), APP), win, href);
    assert.equal('TripDiaryApp' in win, false);
  });
}

test('응답 코드: 앱 host 화면의 TripDiaryBridge.receive에 객체로 건네요', () => {
  const got: unknown[] = [];
  const win: FakeWindow = { TripDiaryBridge: { receive: (message: unknown) => got.push(message) } };
  const reply = appleReply('abc', { identityToken: 'a.b.c', givenName: '길동\u2028', familyName: '</script>' });
  const result = run(replyScript(reply, APP), win, 'https://tripdiary-ashy.vercel.app/auth');
  assert.equal(result, undefined);
  assert.deepEqual(got, [{ type: 'auth.result_v1', id: 'abc', ok: true, kind: 'apple', idToken: 'a.b.c', givenName: '길동\u2028', familyName: '</script>' }]);
});

test('응답 코드: 다른 사이트로 옮겨졌으면 건네지 않아요(토큰 보호)', () => {
  const got: unknown[] = [];
  const win: FakeWindow = { TripDiaryBridge: { receive: (message: unknown) => got.push(message) } };
  run(replyScript(appleReply('abc', { identityToken: 'a.b.c' }), APP), win, 'https://evil.example/');
  assert.deepEqual(got, []);
});

test('응답 코드: 받는 곳이 없어도 오류가 나지 않아요', () => {
  run(replyScript(okReply('abc'), APP), {}, 'https://tripdiary-ashy.vercel.app/');
});

test('JSON 인코딩: U+2028·U+2029를 이스케이프해요', () => {
  const text = jsonForScript({ a: 'x\u2028y\u2029z' });
  assert.equal(text.includes('\u2028') || text.includes('\u2029'), false);
  assert.equal(text, '{"a":"x\\u2028y\\u2029z"}');
  assert.deepEqual(JSON.parse(text), { a: 'x\u2028y\u2029z' });
});

test('Apple 응답: 빈 이름은 빼요', () => {
  assert.deepEqual(appleReply('i', { identityToken: 't.o.k', givenName: null, familyName: '  ' }), { type: 'auth.result_v1', id: 'i', ok: true, kind: 'apple', idToken: 't.o.k' });
  assert.deepEqual(failReply('i', 'busy'), { type: 'auth.result_v1', id: 'i', ok: false, reason: 'busy' });
});

// ───────────── 보낸 화면 확인 ─────────────

const originRows: [name: string, url: unknown, expected: boolean][] = [
  ['iOS 메인 프레임 주소', 'https://tripdiary-ashy.vercel.app/auth?welcome=1', true],
  ['Android origin', 'https://tripdiary-ashy.vercel.app', true],
  ['대문자 host', 'https://TripDiary-Ashy.Vercel.App/', true],
  ['http', 'http://tripdiary-ashy.vercel.app/', false],
  ['다른 사이트', 'https://evil.example/', false],
  ['비슷한 host', 'https://tripdiary-ashy.vercel.app.evil.example/', false],
  ['사용자 정보 속임', 'https://tripdiary-ashy.vercel.app@evil.example/', false],
  ['역슬래시 속임', 'https://evil.example\\tripdiary-ashy.vercel.app/', false],
  ['포트', 'https://tripdiary-ashy.vercel.app:444/', false],
  ['null origin', 'null', false],
  ['빈 값', '', false],
  ['없음', undefined, false],
];
for (const [name, url, expected] of originRows) {
  test(`보낸 화면: ${name}`, () => assert.equal(isAppPageUrl(url, APP), expected));
}

// ───────────── 메시지 읽기 ─────────────

const NONCE = 'a'.repeat(64);
const msg = (value: unknown) => JSON.stringify(value);

const messageRows: [name: string, raw: unknown, platform: AppPlatform, expected: BridgeMessage | null][] = [
  ['시스템 인증 창', msg({ type: OPEN_EXTERNAL, id: 'f00d', url: 'https://x' }), 'android', { type: OPEN_EXTERNAL, id: 'f00d', url: 'https://x' }],
  ['Apple (iOS)', msg({ type: APPLE_NATIVE, id: 'f00d', hashedNonce: NONCE }), 'ios', { type: APPLE_NATIVE, id: 'f00d', hashedNonce: NONCE }],
  ['Apple을 안드로이드에 → invalid', msg({ type: APPLE_NATIVE, id: 'f00d', hashedNonce: NONCE }), 'android', { type: 'invalid', id: 'f00d' }],
  ['Apple nonce 대문자 → invalid', msg({ type: APPLE_NATIVE, id: 'f00d', hashedNonce: 'A'.repeat(64) }), 'ios', { type: 'invalid', id: 'f00d' }],
  ['Apple nonce 짧음 → invalid', msg({ type: APPLE_NATIVE, id: 'f00d', hashedNonce: 'abc' }), 'ios', { type: 'invalid', id: 'f00d' }],
  ['url 없음 → invalid', msg({ type: OPEN_EXTERNAL, id: 'f00d' }), 'ios', { type: 'invalid', id: 'f00d' }],
  ['url 숫자 → invalid', msg({ type: OPEN_EXTERNAL, id: 'f00d', url: 1 }), 'ios', { type: 'invalid', id: 'f00d' }],
  ['모르는 이름은 무시', msg({ type: 'photos.pick_v1', id: 'f00d' }), 'ios', null],
  ['응답 이름은 무시', msg({ type: AUTH_RESULT, id: 'f00d', ok: true }), 'ios', null],
  ['id 없음은 무시', msg({ type: OPEN_EXTERNAL, url: 'https://x' }), 'ios', null],
  ['id 모양이 틀리면 무시', msg({ type: OPEN_EXTERNAL, id: "x');alert(1)//", url: 'https://x' }), 'ios', null],
  ['id 너무 김', msg({ type: OPEN_EXTERNAL, id: 'a'.repeat(65), url: 'https://x' }), 'ios', null],
  ['JSON 아님', 'not json', 'ios', null],
  ['배열', msg([OPEN_EXTERNAL]), 'ios', null],
  ['null', 'null', 'ios', null],
  ['문자열 아님', { type: OPEN_EXTERNAL, id: 'f00d', url: 'https://x' }, 'ios', null],
  ['너무 김', msg({ type: OPEN_EXTERNAL, id: 'f00d', url: 'https://x', pad: 'x'.repeat(70000) }), 'ios', null],
];
for (const [name, raw, platform, expected] of messageRows) {
  test(`메시지: ${name}`, () => assert.deepEqual(parseBridgeMessage(raw, platform), expected));
}

// ───────────── 로그인 주소 확인 ─────────────

type UrlRow = [name: string, url: unknown, redirect: string, platform: AppPlatform, expected: string | null];
const urlRows: UrlRow[] = [
  ['구글 (supabase-js 모양)', `${SB}?provider=google&redirect_to=${ENC_PROD}${CHALLENGE}`, PROD, 'android', 'google'],
  ['카카오', `${SB}?provider=kakao&redirect_to=${ENC_PROD}${CHALLENGE}`, PROD, 'ios', 'kakao'],
  ['Apple iOS', `${SB}?provider=apple&redirect_to=${ENC_PROD}${CHALLENGE}`, PROD, 'ios', 'apple'],
  ['Apple 안드로이드는 거절', `${SB}?provider=apple&redirect_to=${ENC_PROD}${CHALLENGE}`, PROD, 'android', null],
  ['테스트 앱', `${SB}?provider=google&redirect_to=${ENC_TEST}`, TEST, 'android', 'google'],
  ['테스트 앱에 운영 복귀 주소는 거절', `${SB}?provider=google&redirect_to=${ENC_PROD}`, TEST, 'android', null],
  ['운영 앱에 테스트 복귀 주소는 거절', `${SB}?provider=google&redirect_to=${ENC_TEST}`, PROD, 'android', null],
  ['복귀 주소 뒤 쿼리는 받음', `${SB}?provider=google&redirect_to=${encodeURIComponent(`${PROD}?next=1`)}`, PROD, 'ios', 'google'],
  ['복귀 주소 비슷한 것 거절', `${SB}?provider=google&redirect_to=${encodeURIComponent('tripdiary://authx')}`, PROD, 'ios', null],
  ['웹 복귀 주소 거절', `${SB}?provider=google&redirect_to=${encodeURIComponent('https://tripdiary-ashy.vercel.app/auth')}`, PROD, 'ios', null],
  ['복귀 주소 없음', `${SB}?provider=google`, PROD, 'ios', null],
  ['복귀 주소 두 번', `${SB}?provider=google&redirect_to=${ENC_PROD}&redirect_to=https%3A%2F%2Fevil.example`, PROD, 'ios', null],
  ['제공자 두 번', `${SB}?provider=google&provider=github&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['모르는 제공자', `${SB}?provider=github&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['제공자 없음', `${SB}?redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['http', `http://abcdefghijklmnopqrst.supabase.co/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['다른 host', `https://evil.example/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['supabase.co 뒤에 붙인 host', `https://abc.supabase.co.evil.example/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['두 단계 하위 host', `https://a.b.supabase.co/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['supabase.co 자체', `https://supabase.co/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['사용자 정보 속임', `https://abc.supabase.co@evil.example/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['포트', `https://abc.supabase.co:8443/auth/v1/authorize?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['다른 경로', `https://abc.supabase.co/auth/v1/verify?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['경로 뒤에 더 붙음', `https://abc.supabase.co/auth/v1/authorize/x?provider=google&redirect_to=${ENC_PROD}`, PROD, 'ios', null],
  ['조각(#) 있음', `${SB}?provider=google&redirect_to=${ENC_PROD}#x`, PROD, 'ios', null],
  ['쿼리 없음', SB, PROD, 'ios', null],
  ['공백 포함', `${SB}?provider=google&redirect_to=${ENC_PROD} `, PROD, 'ios', null],
  ['잘못된 % 인코딩', `${SB}?provider=google&redirect_to=${ENC_PROD}&x=%E0%A4%A`, PROD, 'ios', null],
  ['문자열 아님', null, PROD, 'ios', null],
];
for (const [name, url, redirect, platform, expected] of urlRows) {
  test(`로그인 주소: ${name}`, () => assert.equal(validateAuthorizeUrl(url, redirect, platform), expected));
}

// ───────────── 복귀 주소 읽기 ─────────────

const UUID = '0b6e4a5c-1f2d-4e3b-9a8c-7d6e5f4a3b2c';
const redirectRows: [name: string, url: unknown, redirect: string, expected: AuthRedirect | null][] = [
  ['code', `${PROD}?code=${UUID}`, PROD, { kind: 'code', code: UUID }],
  ['code, 경로 / 붙음', `${PROD}/?code=${UUID}`, PROD, { kind: 'code', code: UUID }],
  ['code, 다른 값도 있음', `${PROD}?code=${UUID}&state=x`, PROD, { kind: 'code', code: UUID }],
  ['테스트 앱 code', `${TEST}?code=${UUID}`, TEST, { kind: 'code', code: UUID }],
  ['scheme 대문자', `TripDiary://auth?code=${UUID}`, PROD, { kind: 'code', code: UUID }],
  ['오류 코드', `${PROD}?error=access_denied&error_code=user_cancelled&error_description=No+thanks`, PROD, { kind: 'error', error: 'access_denied', errorCode: 'user_cancelled' }],
  ['# 뒤 오류', `${PROD}#error=server_error&error_description=x`, PROD, { kind: 'error', error: 'server_error' }],
  ['오류가 code보다 먼저', `${PROD}?code=${UUID}&error=access_denied`, PROD, { kind: 'error', error: 'access_denied' }],
  ['이상한 오류 값은 일반 오류', `${PROD}?error=%3Cscript%3E`, PROD, { kind: 'error', error: 'server_error' }],
  ['code 모양이 틀림', `${PROD}?code=%3Cx%3E`, PROD, null],
  ['code 두 번', `${PROD}?code=a&code=b`, PROD, null],
  ['code 비어 있음', `${PROD}?code=`, PROD, null],
  ['code 없음', PROD, PROD, null],
  ['다른 앱의 복귀 주소', `${TEST}?code=${UUID}`, PROD, null],
  ['다른 경로', `tripdiary://other?code=${UUID}`, PROD, null],
  ['비슷한 경로', `tripdiary://authx?code=${UUID}`, PROD, null],
  ['하위 경로', `tripdiary://auth/callback?code=${UUID}`, PROD, null],
  ['개발 클라이언트 주소', 'tripdiary://expo-development-client/?url=http%3A%2F%2F10.0.0.2%3A8081', PROD, null],
  ['웹 주소', `https://tripdiary-ashy.vercel.app/auth?code=${UUID}`, PROD, null],
  ['문자열 아님', undefined, PROD, null],
];
for (const [name, url, redirect, expected] of redirectRows) {
  test(`복귀 주소: ${name}`, () => assert.deepEqual(parseAuthRedirect(url, redirect), expected));
}

test('마무리 화면 주소: code와 from=app만', () => {
  assert.equal(authPageUrl(APP, { kind: 'code', code: UUID }), `https://tripdiary-ashy.vercel.app/auth?code=${UUID}&from=app`);
});

test('마무리 화면 주소: 오류는 error·error_code만', () => {
  assert.equal(authPageUrl(APP, { kind: 'error', error: 'access_denied', errorCode: 'bad_oauth_state' }), 'https://tripdiary-ashy.vercel.app/auth?error=access_denied&error_code=bad_oauth_state&from=app');
  assert.equal(authPageUrl(APP, { kind: 'error', errorCode: 'otp_expired' }), 'https://tripdiary-ashy.vercel.app/auth?error_code=otp_expired&from=app');
});

// ───────────── 인증 창 결과 ─────────────

const sessionRows: [name: string, result: unknown, expected: ReturnType<typeof sessionOutcome>][] = [
  ['성공 + code', { type: 'success', url: `${PROD}?code=${UUID}` }, { reply: okReply('i'), load: { kind: 'code', code: UUID } }],
  ['성공 + 오류', { type: 'success', url: `${PROD}?error=access_denied` }, { reply: failReply('i', 'error'), load: { kind: 'error', error: 'access_denied' } }],
  ['성공인데 다른 주소', { type: 'success', url: 'tripdiary://other' }, { reply: failReply('i', 'error'), load: null }],
  ['성공인데 주소 없음', { type: 'success' }, { reply: failReply('i', 'error'), load: null }],
  ['닫음(cancel)', { type: 'cancel' }, { reply: failReply('i', 'cancel'), load: null }],
  ['닫음(dismiss)', { type: 'dismiss' }, { reply: failReply('i', 'cancel'), load: null }],
  ['다른 인증 창이 열려 있음', { type: 'locked' }, { reply: failReply('i', 'busy'), load: null }],
  ['모르는 결과', { type: 'opened' }, { reply: failReply('i', 'error'), load: null }],
  ['예외(null)', null, { reply: failReply('i', 'error'), load: null }],
];
for (const [name, result, expected] of sessionRows) {
  test(`인증 창 결과: ${name}`, () => assert.deepEqual(sessionOutcome('i', result, PROD), expected));
}
