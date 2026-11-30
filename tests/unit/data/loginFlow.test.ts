/**
 * 로그인 흐름 도우미 (src/data/supabase/loginFlow.ts): 돌아갈 경로(같은 사이트만), 첫 실행 "나중에" 표시.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import {
  LOGIN_LATER_KEY,
  LOGIN_RETURN_KEY,
  consumeReturnPath,
  deferLogin,
  isLoginDeferred,
  sanitizeReturnPath,
  saveReturnPath,
  shouldOfferLogin,
} from '@/data/supabase/loginFlow';

const T0 = new Date('2026-11-30T03:00:00Z');
const minutes = (count: number) => new Date(T0.getTime() + count * 60_000);

beforeEach(() => localStorage.clear());
afterEach(() => {
  vi.restoreAllMocks();
  localStorage.clear();
});

describe('sanitizeReturnPath: 같은 사이트의 경로만', () => {
  it.each([
    ['/', '/'],
    ['/plan?trip=t1&date=2026-12-01', '/plan?trip=t1&date=2026-12-01'],
    ['/diary#note', '/diary#note'],
    ['/trips/abc/edit', '/trips/abc/edit'],
    ['/a/../settings?tab=security', '/settings?tab=security'],
    ['/shared/%2F%2Fevil.com', '/shared/%2F%2Fevil.com'],
  ])('%s → %s', (raw, expected) => {
    expect(sanitizeReturnPath(raw)).toBe(expected);
  });

  it.each([
    ['빈 값', ''],
    ['문자열 아님', 42],
    ['null', null],
    ['상대 경로', 'plan'],
    ['다른 사이트 (//)', '//evil.com/plan'],
    ['다른 사이트 (/\\)', '/\\evil.com'],
    ['역슬래시', '/plan\\x'],
    ['절대 주소', 'https://evil.com/'],
    ['같은 모양의 절대 주소', 'http://localhost:3000/plan'],
    ['javascript', 'javascript:alert(1)'],
    ['data', 'data:text/html,hi'],
    ['줄바꿈', '/plan\n/x'],
    ['탭', '/\t/evil.com'],
    ['공백', '/ /evil.com'],
    ['너무 김', `/${'a'.repeat(600)}`],
    ['로그인 화면 자신', '/auth'],
    ['로그인 화면 + 쿼리', '/auth?welcome=1'],
    ['로그인 화면 하위', '/auth/callback'],
    // 정리하면 '//evil.com'이 되는 경로 (점 구간·인코딩한 점·상위 폴더)
    ['점 구간 뒤 //', '/.//evil.com'],
    ['인코딩한 점 뒤 //', '/%2e//evil.com'],
    ['인코딩한 대문자 점 뒤 //', '/%2E//evil.com'],
    ['상위 폴더 뒤 //', '/a/..//evil.com'],
    ['역슬래시 하나', '/\\evil'],
    ['역슬래시 둘', '/\\\\evil'],
    ['// 그대로', '//evil'],
  ])('%s이면 null', (_name, raw) => {
    expect(sanitizeReturnPath(raw)).toBeNull();
  });

  it('정리한 결과는 늘 한 개의 /로 시작하는 같은 사이트 경로예요', () => {
    for (const raw of ['/./plan', '/%2e/plan', '/a/b/../../stats', '/./', '/x/%2e%2e/diary?trip=t1']) {
      const clean = sanitizeReturnPath(raw);
      expect(clean).not.toBeNull();
      expect(clean?.startsWith('/')).toBe(true);
      expect(clean?.startsWith('//')).toBe(false);
    }
  });
});

describe('saveReturnPath · consumeReturnPath', () => {
  it('저장한 경로를 한 번만 꺼내요', () => {
    expect(saveReturnPath('/plan?trip=t1', T0)).toBe(true);
    expect(consumeReturnPath(minutes(2))).toBe('/plan?trip=t1');
    expect(consumeReturnPath(minutes(3))).toBeNull();
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toBeNull();
  });

  it('안전하지 않은 경로는 저장하지 않고, 예전 값도 지워요', () => {
    saveReturnPath('/stats', T0);
    expect(saveReturnPath('//evil.com', T0)).toBe(false);
    expect(consumeReturnPath(T0)).toBeNull();
  });

  it('30분이 지나면 버려요 (오래전에 시작한 로그인으로 엉뚱한 곳에 가지 않게)', () => {
    saveReturnPath('/plan', T0);
    expect(consumeReturnPath(minutes(31))).toBeNull();
  });

  it('시계가 크게 뒤로 간 값도 버려요', () => {
    saveReturnPath('/plan', minutes(10));
    expect(consumeReturnPath(T0)).toBeNull();
  });

  it('저장소에 누가 바꿔 넣은 값도 다시 검사해요', () => {
    localStorage.setItem(LOGIN_RETURN_KEY, JSON.stringify({ path: '//evil.com', at: T0.getTime() }));
    expect(consumeReturnPath(T0)).toBeNull();
    localStorage.setItem(LOGIN_RETURN_KEY, '{broken');
    expect(consumeReturnPath(T0)).toBeNull();
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toBeNull();
  });

  it('저장소를 못 써도 예외 없이 넘어가요', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
      throw new Error('quota');
    });
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
      throw new Error('denied');
    });
    expect(saveReturnPath('/plan', T0)).toBe(false);
    expect(consumeReturnPath(T0)).toBeNull();
    expect(() => deferLogin()).not.toThrow();
    expect(isLoginDeferred()).toBe(false);
  });
});

describe('첫 실행 로그인 "나중에" 표시', () => {
  it('처음에는 없고, 나중에를 누르면 이 기기에 남아요', () => {
    expect(isLoginDeferred()).toBe(false);
    deferLogin();
    expect(isLoginDeferred()).toBe(true);
    expect(localStorage.getItem(LOGIN_LATER_KEY)).toBe('1');
  });

  it('키는 기존 규칙(ttotteona:)을 따르고 SDK 세션 키(ttotteona:auth)와 겹치지 않아요', () => {
    for (const key of [LOGIN_LATER_KEY, LOGIN_RETURN_KEY]) {
      expect(key.startsWith('ttotteona:')).toBe(true);
      expect(key.startsWith('ttotteona:auth')).toBe(false);
    }
  });
});

describe('shouldOfferLogin: 첫 실행 로그인 화면을 보여 줄지', () => {
  it('클라우드 빌드에서 로그아웃 상태로 홈(/)에 처음 들어올 때만', () => {
    expect(shouldOfferLogin({ status: 'signed-out', deferred: false, pathname: '/' })).toBe(true);
  });

  it.each([
    ['나중에를 눌렀음', { status: 'signed-out', deferred: true, pathname: '/' }],
    ['로그인함', { status: 'signed-in', deferred: false, pathname: '/' }],
    ['상태 읽는 중', { status: 'loading', deferred: false, pathname: '/' }],
    ['클라우드 없는 빌드', { status: 'disabled', deferred: false, pathname: '/' }],
    ['공유 링크', { status: 'signed-out', deferred: false, pathname: '/shared/abcd1234' }],
    ['초대 링크', { status: 'signed-out', deferred: false, pathname: '/join/token' }],
    ['법률 화면', { status: 'signed-out', deferred: false, pathname: '/privacy' }],
    ['로그인 화면', { status: 'signed-out', deferred: false, pathname: '/auth' }],
    ['다른 화면', { status: 'signed-out', deferred: false, pathname: '/plan' }],
  ] as const)('%s이면 보여 주지 않아요', (_name, input) => {
    expect(shouldOfferLogin(input)).toBe(false);
  });
});
