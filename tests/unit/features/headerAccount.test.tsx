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

const { FirstRunGate, ProfileEntry } = await import('@/features/auth/HeaderAccount');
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

describe('ProfileEntry — 오른쪽 프로필 아이콘 = 계정 메뉴', () => {
  it.each(['disabled', 'loading'] as const)('%s: 메뉴 = 알림 · 프로필 (머리·회원가입 없음)', (status) => {
    setAuthState({ status });
    open('/trips', <ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴' }));
    const items = screen.getAllByRole('menuitem');
    expect(items.map((item) => item.textContent)).toEqual(['알림', '프로필']);
    expect(items.map((item) => item.getAttribute('href'))).toEqual(['/notifications', '/profile']);
    expect(screen.getByRole('menu').textContent).not.toContain('로그인 전');
  });

  it('/auth(첫 실행 포함)에서는 회원가입 없이 알림 · 프로필이에요', () => {
    open('/auth?welcome=1', <ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, 로그인 전' }));
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['알림', '프로필']);
  });

  it('안 읽은 알림: 프로필 버튼에 배지 하나, 메뉴 맨 위 "알림"에 개수. 9개 넘으면 9+', () => {
    const { rerender } = open('/trips', <ProfileEntry unread={3} />);
    const button = screen.getByRole('button', { name: '계정 메뉴, 로그인 전, 안 읽은 알림 3개' });
    expect(screen.getByTestId('bell-badge').textContent).toBe('3');
    fireEvent.click(button);
    const first = screen.getAllByRole('menuitem')[0]!;
    expect(first.getAttribute('aria-label')).toBe('알림 (안 읽음 3개)');
    expect(first.getAttribute('href')).toBe('/notifications');
    rerender(
      <MemoryRouter initialEntries={['/trips']}>
        <ToastProvider>
          <ProfileEntry unread={12} />
        </ToastProvider>
      </MemoryRouter>,
    );
    expect(screen.getByTestId('bell-badge').textContent).toBe('9+');
  });

  it('안 읽은 알림이 없으면 배지가 없어요', () => {
    open('/trips', <ProfileEntry unread={0} />);
    expect(screen.queryByTestId('bell-badge')).toBeNull();
    expect(screen.getByRole('button', { name: '계정 메뉴, 로그인 전' })).toBeTruthy();
  });

  it.each([true, false])('로그인 전(좁은 화면 %s): 메뉴 = 알림 · 로그인 · 회원가입(플래그 account.guestLogin), "회원가입"은 지금 주소를 돌아갈 경로로 저장해요', (narrow) => {
    setNarrow(narrow);
    open('/plan?trip=t1', <ProfileEntry />);
    const button = screen.getByRole('button', { name: '계정 메뉴, 로그인 전' });
    expect(button.getAttribute('aria-haspopup')).toBe('menu');
    expect(button.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(button);
    expect(button.getAttribute('aria-expanded')).toBe('true');
    const items = screen.getAllByRole('menuitem') as [HTMLElement, HTMLElement, ...HTMLElement[]];
    expect(items.map((item) => item.textContent)).toEqual(['알림', '로그인', '회원가입']);
    expect(document.activeElement).toBe(items[0]);
    expect(items.map((item) => item.getAttribute('href'))).toEqual(['/notifications', '/auth', '/auth']);
    expect(screen.queryByRole('menuitem', { name: '로그아웃' })).toBeNull();
    fireEvent.click(items[2]!);
    expect(where()).toBe('/auth');
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toContain('/plan?trip=t1');
    expect(consumeReturnPath()).toBe('/plan?trip=t1');
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('로그인 뒤: 제공자 표시가 붙고, 메뉴에 이름·제공자 · 알림 · 프로필 · 로그아웃(계정·보안은 설정에서). 이메일은 보이지 않아요', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'secret@example.com', provider: 'kakao' } });
    const { container } = open('/trips', <ProfileEntry />);
    expect(container.querySelector('[aria-hidden="true"] svg')).not.toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, 카카오로 로그인됨' }));
    const menu = screen.getByRole('menu', { name: '계정' });
    expect(menu.textContent).toContain('내 계정');
    expect(menu.textContent).toContain('카카오로 로그인됨');
    expect(screen.getAllByRole('menuitem').map((item) => item.textContent)).toEqual(['알림', '프로필', '로그아웃']);
    expect(screen.queryByText(/secret@example.com/)).toBeNull();
  });

  it('로그인 뒤: 메뉴 머리에 프로필 이름을 먼저 써요', () => {
    fake.name = '민지';
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'apple' } });
    open('/', <ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, Apple로 로그인됨' }));
    expect(screen.getByRole('menu').textContent).toContain('민지');
  });

  it('"로그아웃"을 누르면 그때 로그아웃 코드를 불러 로그아웃하고 메뉴를 닫아요', async () => {
    fake.signOut.mockClear();
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'google' } });
    open('/trips', <ProfileEntry />);
    fireEvent.click(screen.getByRole('button', { name: '계정 메뉴, 구글로 로그인됨' }));
    expect(fake.signOut).not.toHaveBeenCalled();
    await act(async () => {
      fireEvent.click(screen.getByRole('menuitem', { name: '로그아웃' }));
    });
    expect(fake.signOut).toHaveBeenCalledTimes(1);
    expect(await screen.findByText('로그아웃했어요.')).toBeTruthy();
    expect(screen.queryByRole('menu')).toBeNull();
  });

  it('키보드: ↓로 열고 ↑↓로 옮기고 Esc로 닫으면 아이콘으로 돌아와요. 바깥을 누르면 닫혀요', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'google' } });
    open('/trips', <ProfileEntry />);
    const button = screen.getByRole('button', { name: '계정 메뉴, 구글로 로그인됨' });
    fireEvent.keyDown(button, { key: 'ArrowDown' });
    const items = screen.getAllByRole('menuitem') as [HTMLElement, HTMLElement, HTMLElement];
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'ArrowUp' });
    expect(document.activeElement).toBe(items[2]);
    fireEvent.keyDown(items[2], { key: 'ArrowDown' });
    expect(document.activeElement).toBe(items[0]);
    fireEvent.keyDown(items[0], { key: 'Escape' });
    expect(screen.queryByRole('menu')).toBeNull();
    expect(document.activeElement).toBe(button);
    fireEvent.click(button);
    fireEvent.pointerDown(document.body);
    expect(screen.queryByRole('menu')).toBeNull();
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

  it('새 디자인(variant="tripi") 로그인 전: "이 기기에만 저장돼요" 안내와 분홍 "로그인" 하나', () => {
    open('/profile', <AccountCard variant="tripi" />);
    const card = screen.getByRole('region', { name: '이 기기에만 저장돼요' });
    expect(card.textContent).toContain('로그인하면 다른 기기와 맞추고 같이 편집할 수 있어요');
    fireEvent.click(screen.getByRole('link', { name: '로그인' }));
    expect(where()).toBe('/auth');
    expect(consumeReturnPath()).toBe('/profile');
  });

  it('새 디자인 로그인 뒤: 안내 대신 계정 카드(계정 줄·로그아웃)', () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } });
    open('/profile', <AccountCard variant="tripi" />);
    expect(screen.queryByText('이 기기에만 저장돼요')).toBeNull();
    expect(screen.getByRole('region', { name: '계정' })).toBeTruthy();
    expect(screen.getByRole('button', { name: '로그아웃' })).toBeTruthy();
  });

  it('새 디자인도 클라우드 없는 빌드에서는 그리지 않아요(로그인할 곳이 없어요)', () => {
    fake.configured = false;
    setAuthState({ status: 'disabled' });
    const { container } = open('/profile', <AccountCard variant="tripi" />);
    expect(container.querySelector('section')).toBeNull();
  });
});
