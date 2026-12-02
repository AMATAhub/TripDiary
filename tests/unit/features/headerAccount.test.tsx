/**
 * 헤더 계정 자리·프로필 아이콘 표시·첫 실행 로그인 화면 안내 (docs/design/login-external.md 2장·3-3).
 * 로그인 상태는 실제 authState 저장소를 바꿔요. 클라우드 설정 여부만 가짜예요.
 */
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { LOGIN_LATER_KEY, LOGIN_RETURN_KEY, consumeReturnPath, deferLogin, isLoginDeferred } from '@/data/supabase/loginFlow';

const fake = vi.hoisted(() => ({ configured: true, name: '', signOut: vi.fn(async () => ({ ok: true as const, message: '로그아웃했어요.' })) }));
vi.mock('@/data/supabase/auth', () => ({ signOut: fake.signOut }));

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => fake.configured };
});
vi.mock('@/data/hooks', () => ({ usePreferences: () => ({ name: fake.name }) }));

const { FirstRunGate, HeaderAccount, ProfileEntry } = await import('@/features/auth/HeaderAccount');
const { ToastProvider } = await import('@/ui');
const { AccountCard } = await import('@/features/profile/AccountCard');

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function open(path: string, element: React.ReactNode) {
  return render(
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <Routes>
          <Route path="*" element={element} />
        </Routes>
        <Where />
      </ToastProvider>
    </MemoryRouter>,
  );
}

const where = () => screen.getByTestId('where').textContent;

function setNarrow(narrow: boolean | null) {
  if (narrow === null) {
    // @ts-expect-error 테스트에서 지워요(jsdom 기본)
    delete window.matchMedia;
    return;
  }
  window.matchMedia = ((query: string) => ({
    matches: narrow,
    media: query,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
  })) as unknown as typeof window.matchMedia;
}

beforeEach(() => {
  fake.configured = true;
  fake.name = '';
  localStorage.clear();
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});

afterEach(() => {
  cleanup();
  setNarrow(null);
});

describe('HeaderAccount — 로고 옆 계정 자리', () => {
  it.each(['disabled', 'loading'] as const)('%s: 아무것도 그리지 않아요', (status) => {
    setAuthState({ status });
    const { container } = open('/trips', <HeaderAccount />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('로그인 전: "로그인" → /auth, 누르면 지금 주소를 돌아갈 경로로 저장해요', () => {
    open('/plan?trip=t1', <HeaderAccount />);
    const link = screen.getByRole('link', { name: '로그인' });
    expect(link.getAttribute('href')).toBe('/auth');
    expect(link.textContent).toBe('로그인');
    fireEvent.click(link);
    expect(where()).toBe('/auth');
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toContain('/plan?trip=t1');
    expect(consumeReturnPath()).toBe('/plan?trip=t1');
  });

  it('/auth(첫 실행 포함)에서는 숨겨요', () => {
    const { container } = open('/auth?welcome=1', <HeaderAccount />);
    expect(container.querySelector('a')).toBeNull();
  });

  it('로그인 뒤: 제공자와 이름을 말하는 연두 알약 → 설정 › 계정·보안. 이름이 없으면 "내 계정", 이메일은 보이지 않아요', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'secret@example.com', provider: 'kakao' } });
    open('/trips', <HeaderAccount />);
    const link = screen.getByRole('link', { name: '계정: 내 계정, 카카오로 로그인됨' });
    expect(link.getAttribute('href')).toBe('/settings?tab=security');
    expect(link.textContent).toBe('내 계정');
    expect(link.getAttribute('title')).toBe('내 계정');
    expect(screen.queryByText(/secret@example.com/)).toBeNull();
  });

  it('로그인 뒤: 계정 알약 옆에 "로그아웃" 버튼이 있고, 누르면 그때 로그아웃 코드를 불러 로그아웃해요', async () => {
    fake.signOut.mockClear();
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'google' } });
    open('/trips', <HeaderAccount />);
    const button = screen.getByRole('button', { name: '로그아웃' });
    expect(button.getAttribute('type')).toBe('button');
    expect(fake.signOut).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(button);
    });
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('로그아웃했어요.')).toBeTruthy();
  });

  it('로그인 전에는 로그아웃 버튼이 없어요', () => {
    open('/trips', <HeaderAccount />);
    expect(screen.queryByRole('button', { name: '로그아웃' })).toBeNull();
  });

  it('로그인 뒤: 프로필 이름을 먼저 써요', () => {
    fake.name = '민지';
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'apple' } });
    open('/', <HeaderAccount />);
    expect(screen.getByRole('link', { name: '계정: 민지, Apple로 로그인됨' }).textContent).toBe('민지');
  });
});

describe('ProfileEntry — 오른쪽 프로필 아이콘', () => {
  it('로그인 전에는 그대로 "프로필"이에요', () => {
    setNarrow(true);
    open('/', <ProfileEntry />);
    expect(screen.getByRole('link', { name: '프로필' }).getAttribute('href')).toBe('/profile');
  });

  it('휴대폰 폭 + 로그인: 이름표가 "프로필, 구글로 로그인됨"이 되고 제공자 표시가 붙어요', () => {
    setNarrow(true);
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'a@example.com', provider: 'google' } });
    const { container } = open('/', <ProfileEntry />);
    expect(screen.getByRole('link', { name: '프로필, 구글로 로그인됨' }).getAttribute('href')).toBe('/profile');
    expect(container.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
  });

  it('넓은 화면 + 로그인: 이름표는 "프로필" 그대로예요(계정은 로고 옆 자리가 말해요)', () => {
    setNarrow(false);
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'a@example.com', provider: 'google' } });
    open('/', <ProfileEntry />);
    expect(screen.getByRole('link', { name: '프로필' })).toBeTruthy();
  });
});

describe('FirstRunGate — 첫 실행 로그인 화면은 한 번만', () => {
  it('로그아웃 상태로 홈에 들어오면 /auth?welcome=1 로 바꿔 보내고, 보여 준 것으로 쳐요', () => {
    open('/', <FirstRunGate />);
    expect(where()).toBe('/auth?welcome=1');
    expect(localStorage.getItem(LOGIN_LATER_KEY)).toBe('1');
  });

  it('기존 미로그인 사용자도 한 번 보여 주고, 다음부터는 보내지 않아요', () => {
    open('/', <FirstRunGate />);
    expect(where()).toBe('/auth?welcome=1');
    cleanup();
    open('/', <FirstRunGate />);
    expect(where()).toBe('/');
  });

  it('나중에 할게요를 누른 기기에서는 보내지 않아요', () => {
    deferLogin();
    open('/', <FirstRunGate />);
    expect(where()).toBe('/');
  });

  it.each(['/shared/abc123', '/join/tok123', '/terms', '/privacy', '/account-deletion', '/support', '/trips', '/plan?trip=t1'])('%s 로 들어오면 보내지 않아요', (path) => {
    open(path, <FirstRunGate />);
    expect(where()).toBe(path);
    expect(isLoginDeferred()).toBe(false);
  });

  it('클라우드 없는 빌드에서는 보내지 않아요', () => {
    fake.configured = false;
    setAuthState({ status: 'disabled' });
    open('/', <FirstRunGate />);
    expect(where()).toBe('/');
  });

  it('상태를 확인하는 동안은 기다렸다가, 로그아웃으로 확인되면 보내요', () => {
    setAuthState({ status: 'loading' });
    open('/', <FirstRunGate />);
    expect(where()).toBe('/');
    act(() => setAuthState({ status: 'signed-out' }));
    expect(where()).toBe('/auth?welcome=1');
  });

  it('로그인한 사용자는 보내지 않고, 나중에 로그아웃해도 다시 띄우지 않아요', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } });
    open('/', <FirstRunGate />);
    expect(where()).toBe('/');
    act(() => setAuthState({ status: 'signed-out', user: null }));
    expect(where()).toBe('/');
  });
});

describe('프로필 › 계정 카드', () => {
  it('로그인 전: "로그인" → /auth, 누르면 프로필로 돌아올 경로를 저장해요', () => {
    open('/profile', <AccountCard />);
    expect(screen.getByRole('region', { name: '계정' })).toBeTruthy();
    expect(screen.getByText('로그인하면 다른 기기에서도 기록을 이어 써요.')).toBeTruthy();
    fireEvent.click(screen.getByRole('link', { name: '로그인' }));
    expect(where()).toBe('/auth');
    expect(consumeReturnPath()).toBe('/profile');
  });

  it('로그인 뒤: 계정 줄과 계정·보안 링크', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } });
    open('/profile', <AccountCard />);
    expect(screen.getByText('카카오 · 이메일 없음')).toBeTruthy();
    expect(screen.getByRole('link', { name: '계정·보안' }).getAttribute('href')).toBe('/settings?tab=security');
  });

  it('로그인 뒤: 휴대폰 입구인 계정 카드에도 "로그아웃"이 있어요', async () => {
    fake.signOut.mockClear();
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } });
    open('/profile', <AccountCard />);
    await act(async () => {
      fireEvent.click(screen.getByRole('button', { name: '로그아웃' }));
    });
    expect(fake.signOut).toHaveBeenCalledTimes(1);
  });

  it('클라우드 없는 빌드에서는 그리지 않아요', () => {
    fake.configured = false;
    setAuthState({ status: 'disabled' });
    const { container } = open('/profile', <AccountCard />);
    expect(container.querySelector('section')).toBeNull();
  });
});
