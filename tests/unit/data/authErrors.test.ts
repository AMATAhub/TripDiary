/**
 * 로그인 오류 문구(src/data/supabase/authErrors.ts)와 세션 사용자 읽기(authState의 toAuthUser·accountProvider).
 * 서버·제공자·앱 연결의 오류 코드를 해요체 한국어로 바꿔요. 서버 원문은 화면에 보여 주지 않아요.
 */
import { describe, expect, it } from 'vitest';
import { authErrorMessage, isCancelError } from '@/data/supabase/authErrors';
import { accountProvider, hasAppleLogin, toAuthUser } from '@/data/supabase/authState';

const SERVER = '서버에 연결하지 못했어요. 잠시 뒤 다시 시도해 주세요. 기기에 저장된 기록은 그대로예요.';

describe('authErrorMessage', () => {
  it('오프라인이면 무엇보다 먼저 연결 안내', () => {
    expect(authErrorMessage({ offline: true, code: 'provider_disabled' }, { provider: 'kakao' })).toBe('인터넷에 연결되어 있지 않아요. 연결한 뒤 다시 시도해 주세요. 기기에 저장된 기록은 그대로예요.');
  });

  it('취소(앱 창 닫기·제공자 화면에서 거부)는 같은 차분한 안내', () => {
    const cancel = '로그인을 취소했어요. 기기에 저장된 기록은 그대로예요.';
    expect(authErrorMessage({ reason: 'cancel' })).toBe(cancel);
    expect(authErrorMessage({ code: 'access_denied' }, { provider: 'kakao' })).toBe(cancel);
    expect(isCancelError({ reason: 'cancel' })).toBe(true);
    expect(isCancelError({ code: 'access_denied' })).toBe(true);
    expect(isCancelError({ reason: 'error' })).toBe(false);
  });

  it.each([
    [{ reason: 'busy' }, '로그인 창이 이미 열려 있어요. 열린 창에서 마무리해 주세요.'],
    [{ reason: 'timeout' }, '로그인이 끝나지 않아 멈췄어요. 다시 시도해 주세요.'],
    [{ reason: 'unavailable' }, '이 앱 버전에서는 이 방법으로 로그인할 수 없어요. 앱을 업데이트해 주세요.'],
    [{ reason: 'invalid' }, '카카오 로그인 화면을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.'],
    [{ reason: 'error' }, '카카오 로그인 화면을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.'],
  ] as const)('앱 연결 실패 %o', (input, expected) => {
    expect(authErrorMessage(input, { provider: 'kakao' })).toBe(expected);
  });

  it.each([
    ['provider_disabled', 'apple', '지금은 Apple로 로그인할 수 없어요. 다른 방법으로 로그인해 주세요.'],
    ['provider_disabled', undefined, '지금은 이 방법으로 로그인할 수 없어요. 다른 방법으로 로그인해 주세요.'],
    ['bad_oauth_state', 'google', '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.'],
    ['bad_oauth_callback', 'google', '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.'],
    ['flow_state_not_found', 'google', '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.'],
    ['flow_state_expired', 'google', '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.'],
    ['bad_code_verifier', 'google', '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.'],
    ['email_exists', 'kakao', '이 이메일은 다른 로그인 방법으로 이미 가입돼 있어요. 처음 가입한 방법으로 로그인해 주세요.'],
    ['identity_already_exists', 'kakao', '이 이메일은 다른 로그인 방법으로 이미 가입돼 있어요. 처음 가입한 방법으로 로그인해 주세요.'],
    ['user_already_exists', 'kakao', '이 이메일은 다른 로그인 방법으로 이미 가입돼 있어요. 처음 가입한 방법으로 로그인해 주세요.'],
    ['signup_disabled', 'google', '지금은 새로 가입할 수 없어요. 이미 가입했다면 처음 쓴 방법으로 로그인해 주세요.'],
    ['user_banned', 'google', '이 계정은 지금 로그인할 수 없어요. 도움말의 문의로 알려 주세요.'],
    ['over_request_rate_limit', 'google', '요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.'],
    ['session_not_found', 'google', '로그인 시간이 지났어요. 다시 로그인해 주세요.'],
    ['refresh_token_not_found', 'google', '로그인 시간이 지났어요. 다시 로그인해 주세요.'],
    ['bad_jwt', 'apple', 'Apple 로그인을 확인하지 못했어요. 다시 시도해 주세요.'],
    ['invalid_credentials', 'apple', 'Apple 로그인을 확인하지 못했어요. 다시 시도해 주세요.'],
    ['server_error', 'google', SERVER],
    ['temporarily_unavailable', 'google', SERVER],
    ['unexpected_failure', 'google', SERVER],
  ] as const)('코드 %s (%s)', (code, provider, expected) => {
    expect(authErrorMessage({ code }, { provider })).toBe(expected);
  });

  it('상태 코드: 429는 요청 제한, 5xx와 0(연결 실패)은 서버 안내', () => {
    expect(authErrorMessage({ status: 429 })).toBe('요청이 많아 잠시 막혔어요. 잠시 뒤 다시 시도해 주세요.');
    expect(authErrorMessage({ status: 503 })).toBe(SERVER);
    expect(authErrorMessage({ status: 0 })).toBe(SERVER);
  });

  it('모르는 코드는 제공자 이름을 넣은 기본 문구, 정한 기본 문구가 있으면 그것', () => {
    expect(authErrorMessage({ code: 'validation_failed', status: 400 }, { provider: 'google' })).toBe('구글로 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    expect(authErrorMessage({ code: 'whatever' }, { provider: 'kakao' })).toBe('카카오로 로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    expect(authErrorMessage({ code: 'whatever' })).toBe('로그인하지 못했어요. 잠시 뒤 다시 시도해 주세요.');
    expect(authErrorMessage({}, { fallback: '로그아웃하지 못했어요.' })).toBe('로그아웃하지 못했어요.');
  });

  it('서버 원문(description)은 쓰지 않아요', () => {
    const message = authErrorMessage({ code: 'whatever', description: '<script>bad</script> raw server text' } as never);
    expect(message).not.toContain('raw server text');
  });
});

describe('accountProvider · toAuthUser', () => {
  it('app_metadata.provider를 먼저 봐요', () => {
    expect(accountProvider({ id: 'u', app_metadata: { provider: 'kakao', providers: ['kakao', 'google'] }, identities: [{ provider: 'google' }] })).toBe('kakao');
  });

  it('없거나 모르는 값이면 identities에서 아는 제공자를 찾아요', () => {
    expect(accountProvider({ id: 'u', app_metadata: { provider: 'github' }, identities: [{ provider: 'github' }, { provider: 'apple' }] })).toBe('apple');
    expect(accountProvider({ id: 'u', identities: [{ provider: 'google' }] })).toBe('google');
  });

  it('같은 이메일로 합쳐진 계정: 가장 최근에 로그인한 방법을 써요(구글로 만든 계정에 Apple로 로그인 → apple)', () => {
    const user = {
      id: 'u',
      email: 'me@gmail.com',
      app_metadata: { provider: 'google', providers: ['google', 'apple'] },
      identities: [
        { provider: 'google', last_sign_in_at: '2026-11-30T10:00:00Z', identity_data: { email: 'me@gmail.com' } },
        { provider: 'apple', last_sign_in_at: '2026-11-30T15:00:00Z', identity_data: { email: 'abc@privaterelay.appleid.com' } },
      ],
    };
    expect(accountProvider(user)).toBe('apple');
    expect(toAuthUser(user)).toEqual({ id: 'u', email: 'abc@privaterelay.appleid.com', provider: 'apple', providers: ['google', 'apple'] });
  });

  it('toAuthUser.providers: 연결된 아는 방법을 모두 담고(회원탈퇴 Apple 연결 끊기용), hasAppleLogin이 그걸 봐요', () => {
    const linked = toAuthUser({ id: 'u', app_metadata: { provider: 'google', providers: ['google', 'github', 'apple'] }, identities: [{ provider: 'google' }] });
    expect(linked?.providers).toEqual(['google', 'apple']);
    expect(hasAppleLogin(linked)).toBe(true);
    expect(hasAppleLogin(toAuthUser({ id: 'u', identities: [{ provider: 'kakao' }] }))).toBe(false);
    expect(hasAppleLogin({ id: 'u', email: null, provider: 'apple' })).toBe(true);
    expect(hasAppleLogin(null)).toBe(false);
  });

  it('다시 구글로 로그인하면 구글, 모르는 방법이나 시각이 틀린 줄은 건너뛰어요', () => {
    expect(
      accountProvider({
        id: 'u',
        app_metadata: { provider: 'google' },
        identities: [
          { provider: 'google', last_sign_in_at: '2026-12-01T09:00:00Z' },
          { provider: 'apple', last_sign_in_at: '2026-11-30T15:00:00Z' },
          { provider: 'github', last_sign_in_at: '2026-12-02T00:00:00Z' },
          { provider: 'kakao', last_sign_in_at: 'not-a-date' },
        ],
      }),
    ).toBe('google');
  });

  it('예전 이메일 가입자는 email, 아무것도 모르면 null', () => {
    expect(accountProvider({ id: 'u', app_metadata: { provider: 'email' } })).toBe('email');
    expect(accountProvider({ id: 'u', app_metadata: null, identities: null })).toBeNull();
    expect(accountProvider(null)).toBeNull();
  });

  it('toAuthUser: 이메일은 있으면 그대로, 없거나 비면 null, 제공자를 함께 담아요', () => {
    expect(toAuthUser({ id: 'u1', email: 'a@example.com', app_metadata: { provider: 'google' } })).toEqual({ id: 'u1', email: 'a@example.com', provider: 'google' });
    expect(toAuthUser({ id: 'u2', email: '', app_metadata: { provider: 'kakao' } })).toEqual({ id: 'u2', email: null, provider: 'kakao' });
    expect(toAuthUser({ id: 'u3', app_metadata: { provider: 'apple' } })).toEqual({ id: 'u3', email: null, provider: 'apple' });
    expect(toAuthUser(null)).toBeNull();
    expect(toAuthUser({ id: '' })).toBeNull();
  });
});
