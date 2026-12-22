/**
 * /auth 로그인 화면 (docs/design/login-external.md 3·4장).
 * - 제공자 버튼: 카카오·구글·Apple 순서, 안드로이드 앱(가짜 TripDiaryApp)에서는 Apple 없음
 * - 진행 중·취소(안내, 오류 아님)·오류·오프라인·마무리 중·예전 링크 안내
 * - 나중에 할게요 → 돌아갈 경로, 로그인 끝 → 돌아갈 경로 + 토스트, 앱 표시(from=app) 지우기
 * 로그인 동작(signInWithProvider·signOut)은 가짜예요. 상태는 실제 authState 저장소를 바꿔요.
 */
import { act, cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter, Route, Routes, useLocation } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { AuthResult } from '@/data/supabase/auth';
import { AUTH_CANCELLED_MESSAGE } from '@/data/supabase/authErrors';
import { setAuthState } from '@/data/supabase/authState';
import { LOGIN_LATER_KEY, LOGIN_RETURN_KEY, isLoginDeferred, saveReturnPath } from '@/data/supabase/loginFlow';
import { APPLE_CONFIRM_KEY, markAppleConfirm } from '@/data/supabase/appleRevoke';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { ToastProvider } from '@/ui';

const fake = vi.hoisted(() => ({
  configured: true,
  signIn: vi.fn<(provider: string) => Promise<unknown>>(),
  signOut: vi.fn<() => Promise<unknown>>(),
}));

vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => fake.configured, getCloudConfig: () => (fake.configured ? { url: 'https://abc.supabase.co', anonKey: 'anon' } : null) };
});
vi.mock('@/data/supabase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/auth')>();
  const { useSyncExternalStore } = await import('react');
  const store = await import('@/data/supabase/authState');
  return {
    ...actual,
    signInWithProvider: (provider: string) => fake.signIn(provider),
    signOut: () => fake.signOut(),
    // 실제 initAuth(SDK)를 부르지 않고 상태 저장소만 읽어요
    useAuth: () => useSyncExternalStore(store.subscribeAuth, store.getAuthState, store.getAuthState),
  };
});

const { default: AuthPage } = await import('@/features/auth');
const { LoginToast } = await import('@/features/auth/HeaderAccount');

type AnyWindow = Window & Record<string, unknown>;
const win = window as unknown as AnyWindow;

function Where() {
  const location = useLocation();
  return <div data-testid="where">{`${location.pathname}${location.search}`}</div>;
}

function open(path: string) {
  return render(
    <StoreProvider store={new AppStore(new MemoryRepository())}>
    <MemoryRouter initialEntries={[path]}>
      <ToastProvider>
        <LoginToast />
        <Routes>
          <Route path="/auth" element={<AuthPage />} />
          <Route path="*" element={null} />
        </Routes>
        <Where />
      </ToastProvider>
    </MemoryRouter>
    </StoreProvider>,
  );
}

const where = () => screen.getByTestId('where').textContent;
const providerButtons = () => within(screen.getByRole('group', { name: '로그인 방법' })).getAllByRole('button');
const button = (name: string) => screen.getByRole('button', { name });
const deferred = <T,>() => {
  let resolve!: (value: T) => void;
  const promise = new Promise<T>((done) => (resolve = done));
  return { promise, resolve };
};
const flush = () => act(async () => undefined);

function setOnline(online: boolean) {
  Object.defineProperty(window.navigator, 'onLine', { configurable: true, get: () => online });
  window.dispatchEvent(new Event(online ? 'online' : 'offline'));
}

beforeEach(() => {
  fake.configured = true;
  fake.signIn.mockReset();
  fake.signOut.mockReset();
  localStorage.clear();
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});

afterEach(() => {
  cleanup();
  setOnline(true);
  delete win.TripDiaryApp;
  delete win.ReactNativeWebView;
});

describe('제공자 버튼', () => {
  it('웹: 카카오 → 구글 → Apple 순서, 같은 버튼 모양이에요', () => {
    open('/auth');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('로그인');
    expect(providerButtons().map((item) => item.textContent)).toEqual(['카카오로 계속하기', '구글로 계속하기', 'Apple로 계속하기']);
    expect(providerButtons().every((item) => !(item as HTMLButtonElement).disabled)).toBe(true);
    // 이메일·비밀번호 입력 칸과 탭이 없어요
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.queryByRole('tab')).toBeNull();
  });

  it('안드로이드 앱 안에서는 Apple 버튼이 없어요 (빈자리 없이 두 개)', () => {
    win.TripDiaryApp = { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };
    win.ReactNativeWebView = { postMessage: () => undefined };
    open('/auth');
    expect(providerButtons().map((item) => item.textContent)).toEqual(['카카오로 계속하기', '구글로 계속하기']);
  });

  it('앱이 연결 정보를 늦게 넣어도(안드로이드 injectedJavaScript) 다시 맞춰 Apple 버튼을 거둬요', () => {
    open('/auth');
    expect(providerButtons()).toHaveLength(3);
    win.TripDiaryApp = { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };
    win.ReactNativeWebView = { postMessage: () => undefined };
    act(() => {
      window.dispatchEvent(new Event('focus'));
    });
    expect(providerButtons().map((item) => item.textContent)).toEqual(['카카오로 계속하기', '구글로 계속하기']);
    expect(screen.queryByText(/이메일 가리기/)).toBeNull();
  });

  it('이벤트가 없어도 그린 뒤 잠시 있다가 앱 정보를 다시 봐요', () => {
    vi.useFakeTimers();
    try {
      open('/auth');
      expect(providerButtons()).toHaveLength(3);
      win.TripDiaryApp = { bridge: 1, platform: 'android', capabilities: ['auth.openExternal_v1'], authRedirect: 'tripdiary://auth' };
      win.ReactNativeWebView = { postMessage: () => undefined };
      act(() => {
        vi.advanceTimersByTime(1000);
      });
      expect(providerButtons()).toHaveLength(2);
    } finally {
      vi.useRealTimers();
    }
  });

  it('아이폰 앱 안에서는 Apple도 보여요', () => {
    win.TripDiaryApp = { bridge: 1, platform: 'ios', capabilities: ['auth.openExternal_v1', 'auth.appleNative_v1'], authRedirect: 'tripdiary://auth' };
    win.ReactNativeWebView = { postMessage: () => undefined };
    open('/auth');
    expect(providerButtons()).toHaveLength(3);
  });

  it('도움 줄과 약관 줄의 링크가 있어요', () => {
    open('/auth');
    expect(screen.getByText('나중에 설정 › 계정·보안에서 로그인할 수 있어요.')).toBeTruthy();
    expect(screen.getByText("Apple '이메일 가리기'로 로그인하면 다른 로그인 방법과 계정이 따로 생겨요.")).toBeTruthy();
    expect(screen.getByRole('link', { name: '이용약관' }).getAttribute('href')).toBe('/terms');
    expect(screen.getByRole('link', { name: '개인정보 처리방침' }).getAttribute('href')).toBe('/privacy');
  });

  it('로그인 상태를 확인하는 동안은 버튼이 흐리고(누를 수 없음) 묶음이 aria-busy예요. 나중에 할게요는 눌러져요', () => {
    setAuthState({ status: 'loading' });
    open('/auth');
    expect(providerButtons().every((item) => (item as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.getByRole('group', { name: '로그인 방법' }).getAttribute('aria-busy')).toBe('true');
    expect((button('나중에 할게요') as HTMLButtonElement).disabled).toBe(false);
  });
});

describe('진행·취소·오류', () => {
  it('누르면 그 제공자로 로그인을 시작하고, 이동하는 동안 기다림 상태를 그대로 둬요', async () => {
    const pending = deferred<AuthResult>();
    fake.signIn.mockReturnValue(pending.promise);
    open('/auth');
    fireEvent.click(button('카카오로 계속하기'));
    expect(fake.signIn).toHaveBeenCalledWith('kakao');
    // 로그인을 시작하면 첫 실행 화면을 본 것으로 쳐요(앱이 다시 시작돼 /로 열려도 돌아갈 경로를 덮어쓰지 않게)
    expect(isLoginDeferred()).toBe(true);
    expect(screen.getByText('카카오 로그인 화면을 여는 중이에요…')).toBeTruthy();
    const [kakao, google, apple] = providerButtons() as HTMLButtonElement[];
    expect(kakao?.disabled).toBe(false);
    expect(kakao?.getAttribute('aria-disabled')).toBe('true');
    expect(google?.disabled).toBe(true);
    expect(apple?.disabled).toBe(true);
    // 다시 눌러도 두 번 시작하지 않아요
    fireEvent.click(kakao!);
    expect(fake.signIn).toHaveBeenCalledTimes(1);

    pending.resolve({ ok: true, message: '로그인 화면으로 이동해요.', redirecting: true });
    await flush();
    expect(google?.disabled).toBe(true);
    expect(screen.getByText('카카오 로그인 화면을 여는 중이에요…')).toBeTruthy();
    expect((button('나중에 할게요') as HTMLButtonElement).disabled).toBe(false);
  });

  it('취소는 오류 색 없이 안내로 보이고, 버튼을 다시 켜고 누른 버튼으로 포커스를 돌려요', async () => {
    fake.signIn.mockResolvedValue({ ok: false, error: AUTH_CANCELLED_MESSAGE, cancelled: true });
    open('/auth');
    fireEvent.click(button('구글로 계속하기'));
    await flush();
    expect(screen.getByText(AUTH_CANCELLED_MESSAGE)).toBeTruthy();
    expect(screen.getByText(AUTH_CANCELLED_MESSAGE).closest('[aria-live="polite"]')).not.toBeNull();
    expect(screen.queryByRole('alert')).toBeNull();
    expect(providerButtons().every((item) => !(item as HTMLButtonElement).disabled)).toBe(true);
    expect(document.activeElement).toBe(button('구글로 계속하기'));
  });

  it('오류는 오류 안내(alert)로 보이고 버튼을 다시 켜요', async () => {
    fake.signIn.mockResolvedValue({ ok: false, error: '카카오 로그인 화면을 열지 못했어요. 잠시 뒤 다시 시도해 주세요.' });
    open('/auth');
    fireEvent.click(button('카카오로 계속하기'));
    await flush();
    expect(screen.getByRole('alert').textContent).toContain('카카오 로그인 화면을 열지 못했어요.');
    // 오류는 alert 하나로만 읽혀요(polite 영역 안에 두지 않아요)
    expect(screen.getByRole('alert').closest('[aria-live]')).toBeNull();
    expect(providerButtons().every((item) => !(item as HTMLButtonElement).disabled)).toBe(true);
  });

  it('복귀 주소의 취소(access_denied)는 안내, 그 밖의 오류는 alert', () => {
    setAuthState({ linkError: AUTH_CANCELLED_MESSAGE });
    open('/auth?error=access_denied');
    expect(screen.getByText(AUTH_CANCELLED_MESSAGE)).toBeTruthy();
    expect(screen.queryByRole('alert')).toBeNull();
    cleanup();
    setAuthState({ linkError: '로그인 시간이 지났어요. 다시 로그인해 주세요.' });
    open('/auth?error=server_error');
    expect(screen.getByRole('alert').textContent).toContain('로그인 시간이 지났어요.');
  });

  it('처음부터 오프라인이면 버튼을 흐리게 두고 안내해요. 연결되면 저절로 켜요', () => {
    setOnline(false);
    open('/auth');
    expect(screen.getByText('지금은 오프라인이에요. 연결되면 로그인할 수 있어요. 기록은 그대로 이 기기에 있어요.')).toBeTruthy();
    expect(providerButtons().every((item) => (item as HTMLButtonElement).disabled)).toBe(true);
    act(() => setOnline(true));
    expect(providerButtons().every((item) => !(item as HTMLButtonElement).disabled)).toBe(true);
    expect(screen.queryByText(/지금은 오프라인이에요/)).toBeNull();
  });
});

describe('첫 실행·나중에·예전 링크', () => {
  it('?welcome=1: 첫 실행 문구를 보여 주고, 보여 준 순간 본 것으로 쳐요', () => {
    open('/auth?welcome=1');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('어느 기기에서든 여행을 이어 써요');
    expect(screen.getByText(/로그인하지 않아도 모든 기능을 쓸 수 있어요/)).toBeTruthy();
    expect(isLoginDeferred()).toBe(true);
  });

  it('나중에 할게요: 기기에 남기고 돌아갈 경로로(없으면 홈) 가요', () => {
    saveReturnPath('/plan?trip=t1');
    open('/auth');
    fireEvent.click(button('나중에 할게요'));
    expect(localStorage.getItem(LOGIN_LATER_KEY)).toBe('1');
    expect(where()).toBe('/plan?trip=t1');
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toBeNull();
    cleanup();
    open('/auth?welcome=1');
    fireEvent.click(button('나중에 할게요'));
    expect(where()).toBe('/');
  });

  it.each([
    ['/auth?mode=signup', '이제 이메일 가입 없이, 쓰던 계정으로 바로 시작해요.'],
    ['/auth?mode=reset', '이메일·비밀번호 로그인은 이제 쓰지 않아요. 아래 계정으로 로그인해 주세요. 이 기기의 기록은 그대로예요.'],
    ['/auth?mode=update&welcome=1', '이메일·비밀번호 로그인은 이제 쓰지 않아요. 아래 계정으로 로그인해 주세요. 이 기기의 기록은 그대로예요.'],
  ])('%s: 한 줄 안내, 입력 칸 없음, 보통 제목', (path, text) => {
    open(path);
    expect(screen.getByText(text)).toBeTruthy();
    expect(screen.queryByRole('textbox')).toBeNull();
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('로그인');
    expect(providerButtons()).toHaveLength(3);
  });

  it('모르는 mode는 안내 없이 보통 화면이에요', () => {
    open('/auth?mode=weird');
    // 예전 링크 안내(이메일 가입·이메일·비밀번호)가 없어요. Apple 도움 줄의 '이메일 가리기'는 늘 있는 문구라 빼고 봐요.
    expect(screen.queryByText(/이메일 가입|이메일·비밀번호/)).toBeNull();
  });
});

describe('로그인 끝', () => {
  it('복귀 주소(?code=…&from=app)를 처리하는 동안 마무리 중, 세션이 생기면 돌아갈 경로로 가고 토스트를 띄워요', async () => {
    setAuthState({ status: 'loading' });
    saveReturnPath('/diary?trip=t2');
    open('/auth?code=abc&from=app');
    expect(screen.getByText('로그인을 마무리하는 중이에요…')).toBeTruthy();
    expect(providerButtons().every((item) => (item as HTMLButtonElement).disabled)).toBe(true);
    act(() => setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } }));
    await flush();
    expect(where()).toBe('/diary?trip=t2');
    expect(screen.getByRole('status').textContent).toContain('카카오로 로그인했어요.');
  });

  it('회원탈퇴 전 Apple 확인에서 돌아오면 탈퇴 화면으로 가고 "로그인했어요" 토스트는 띄우지 않아요', async () => {
    setAuthState({ status: 'loading' });
    saveReturnPath('/settings?tab=security');
    markAppleConfirm('u1', 'tag-before');
    open('/auth?code=abc');
    act(() => setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'x@privaterelay.appleid.com', provider: 'apple' } }));
    await flush();
    expect(where()).toBe('/settings?tab=security');
    expect(screen.queryByText(/로그인했어요/)).toBeNull();
    localStorage.removeItem(APPLE_CONFIRM_KEY);
  });

  it('돌아갈 경로가 없으면 홈으로 가요', async () => {
    setAuthState({ status: 'loading' });
    open('/auth?code=abc');
    act(() => setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'a@example.com', provider: 'google' } }));
    await flush();
    expect(where()).toBe('/');
    expect(screen.getByRole('status').textContent).toContain('구글로 로그인했어요.');
  });

  it('복귀에 실패하면 주소에서 앱 표시(from)와 쓴 code를 지우고 다른 값은 남겨요', async () => {
    setAuthState({ status: 'loading' });
    open('/auth?code=abc&from=app&welcome=1');
    act(() => setAuthState({ status: 'signed-out', linkError: '로그인 시간이 지났거나 다른 브라우저에서 돌아왔어요. 처음부터 다시 시도해 주세요.' }));
    await flush();
    expect(where()).toBe('/auth?welcome=1');
    expect(screen.getByRole('alert').textContent).toContain('처음부터 다시 시도해 주세요.');
  });

  it('아이폰 앱 Apple처럼 이 화면에서 바로 로그인이 끝나면 돌아갈 경로로 가요', async () => {
    fake.signIn.mockImplementation(async () => {
      setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'x@privaterelay.appleid.com', provider: 'apple' } });
      return { ok: true, message: '반가워요. 여행을 이어가 볼까요?' };
    });
    open('/auth');
    fireEvent.click(button('Apple로 계속하기'));
    await flush();
    expect(where()).toBe('/');
    expect(screen.getByRole('status').textContent).toContain('Apple로 로그인했어요.');
  });

  it('이미 로그인한 채로 열면 "로그인했어요"와 계정 줄을 보여 주고 다른 곳으로 옮기지 않아요', async () => {
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: null, provider: 'kakao' } });
    open('/auth');
    await flush();
    expect(where()).toBe('/auth');
    expect(screen.getByRole('heading', { level: 1 }).textContent).toBe('로그인했어요');
    expect(screen.getByText('카카오 · 이메일 없음')).toBeTruthy();
    expect(screen.getByRole('link', { name: '계정·보안 설정' }).getAttribute('href')).toBe('/settings?tab=security');
    expect(screen.queryByRole('group', { name: '로그인 방법' })).toBeNull();
  });
});

describe('클라우드 없는 빌드', () => {
  it('이 기기 저장 안내와 먼저 둘러보기만 보여요', () => {
    fake.configured = false;
    setAuthState({ status: 'disabled' });
    open('/auth?welcome=1');
    expect(screen.getByText('이 기기에서 로그인 없이 여행을 계획하고 기록할 수 있어요. 동기화와 함께 편집은 이 버전에서 제공하지 않아요.')).toBeTruthy();
    expect(screen.queryByRole('group', { name: '로그인 방법' })).toBeNull();
    expect(screen.getByRole('link', { name: '먼저 둘러보기' }).getAttribute('href')).toBe('/');
    expect(isLoginDeferred()).toBe(false);
  });
});

