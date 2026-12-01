/**
 * 계정 표기와 /auth 문구 고르기 (순수 함수, docs/design/login-external.md 2-3·3-3·4·5-1).
 */
import { describe, expect, it } from 'vitest';
import { accountAriaLabel, accountDisplayName, accountLine, isHiddenAppleEmail, signedInMessage, viaProvider } from '@/features/auth/account';
import { AUTH_COPY, legacyNotice, openingMessage } from '@/features/auth/copy';

const params = (text: string) => new URLSearchParams(text);

describe('accountLine — 설정 계정 줄 표기', () => {
  it.each([
    [{ provider: 'google' as const, email: 'name@example.com' }, '구글 · name@example.com'],
    [{ provider: 'apple' as const, email: 'name@icloud.com' }, 'Apple · name@icloud.com'],
    [{ provider: 'apple' as const, email: 'x1y2@privaterelay.appleid.com' }, 'Apple · 이메일 가림'],
    [{ provider: 'kakao' as const, email: null }, '카카오 · 이메일 없음'],
    [{ provider: 'email' as const, email: 'old@example.com' }, '이메일 · old@example.com'],
    [{ provider: null, email: 'who@example.com' }, 'who@example.com'],
    [{ provider: null, email: null }, '이메일 없음'],
  ])('%o → %s', (user, expected) => {
    expect(accountLine(user)).toBe(expected);
  });

  it('사용자가 없거나 이메일이 빈 글자면 "이메일 없음"', () => {
    expect(accountLine(null)).toBe('이메일 없음');
    expect(accountLine({ provider: 'kakao', email: '  ' })).toBe('카카오 · 이메일 없음');
  });

  it('Apple 중계 주소는 대소문자와 앞뒤 공백을 가리지 않아요', () => {
    expect(isHiddenAppleEmail(' A@PrivateRelay.AppleID.com ')).toBe(true);
    expect(isHiddenAppleEmail('a@appleid.com')).toBe(false);
    expect(isHiddenAppleEmail('privaterelay.appleid.com@evil.example')).toBe(false);
    expect(isHiddenAppleEmail(null)).toBe(false);
  });
});

describe('헤더 계정 이름', () => {
  it('프로필 이름 → 없으면 "내 계정" (이메일은 쓰지 않아요)', () => {
    expect(accountDisplayName(' 민지 ')).toBe('민지');
    expect(accountDisplayName('')).toBe('내 계정');
    expect(accountDisplayName(undefined)).toBe('내 계정');
  });

  it('화면 낭독기 이름에 보이는 이름과 제공자가 들어가요', () => {
    expect(accountAriaLabel('민지', 'kakao')).toBe('계정: 민지, 카카오로 로그인됨');
    expect(accountAriaLabel('내 계정', 'apple')).toBe('계정: 내 계정, Apple로 로그인됨');
    expect(accountAriaLabel('내 계정', null)).toBe('계정: 내 계정, 로그인됨');
  });

  it('로그인 토스트와 "…로" 표기', () => {
    expect(viaProvider('google')).toBe('구글로');
    expect(signedInMessage('kakao')).toBe('카카오로 로그인했어요.');
    expect(signedInMessage(null)).toBe('로그인했어요.');
  });
});

describe('/auth 문구', () => {
  it('진행 문구는 제공자 이름만 바뀌어요', () => {
    expect(openingMessage('kakao')).toBe('카카오 로그인 화면을 여는 중이에요…');
    expect(openingMessage('apple')).toBe('Apple 로그인 화면을 여는 중이에요…');
  });

  it('예전 링크: signup은 가입 안내, reset·update·만료된 메일 링크는 비밀번호 안내, 모르는 값은 안내 없음', () => {
    expect(legacyNotice(params('mode=signup'), params(''))).toBe(AUTH_COPY.legacySignup);
    expect(legacyNotice(params('mode=reset'), params(''))).toBe(AUTH_COPY.legacyPassword);
    expect(legacyNotice(params('mode=update'), params(''))).toBe(AUTH_COPY.legacyPassword);
    expect(legacyNotice(params(''), params('error=access_denied&error_code=otp_expired'))).toBe(AUTH_COPY.legacyPassword);
    expect(legacyNotice(params('mode=weird'), params(''))).toBeNull();
    expect(legacyNotice(params('error=access_denied'), params(''))).toBeNull();
  });
});
