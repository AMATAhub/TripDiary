/**
 * 설정 › 계정·보안 › 계정·동기화 카드 (docs/design/login-external.md 5장).
 * 계정 줄 표기("구글 · 이메일", "Apple · 이메일 가림", "카카오 · 이메일 없음"), 로그인 전 버튼, 탈퇴 확인 창 표기.
 */
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { type AuthUser, setAuthState } from '@/data/supabase/authState';
import { consumeReturnPath } from '@/data/supabase/loginFlow';
import { ToastProvider } from '@/ui';

const fake = vi.hoisted(() => ({ configured: true }));
vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => fake.configured };
});
vi.mock('@/data/supabase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/auth')>();
  const { useSyncExternalStore } = await import('react');
  const store = await import('@/data/supabase/authState');
  return { ...actual, useAuth: () => useSyncExternalStore(store.subscribeAuth, store.getAuthState, store.getAuthState) };
});

const { SecurityTab } = await import('@/features/settings/SecurityTab');

function open() {
  return render(
    <StoreProvider store={new AppStore(new MemoryRepository())}>
      <MemoryRouter initialEntries={['/settings?tab=security']}>
        <ToastProvider>
          <SecurityTab />
        </ToastProvider>
      </MemoryRouter>
    </StoreProvider>,
  );
}

const accountCard = () => screen.getByRole('region', { name: '계정·동기화' });
const signIn = (user: AuthUser) => setAuthState({ status: 'signed-in', user, linkError: null });

beforeAll(() => {
  // jsdom에는 <dialog>의 showModal·close가 없어요
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  fake.configured = true;
  localStorage.clear();
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});
afterEach(cleanup);

describe('계정 줄', () => {
  it.each([
    [{ id: 'u', email: 'name@example.com', provider: 'google' as const }, '구글 · name@example.com'],
    [{ id: 'u', email: 'ab12@privaterelay.appleid.com', provider: 'apple' as const }, 'Apple · 이메일 가림'],
    [{ id: 'u', email: null, provider: 'kakao' as const }, '카카오 · 이메일 없음'],
  ])('%o → %s', (user, text) => {
    signIn(user);
    open();
    expect(within(accountCard()).getByText(text)).toBeTruthy();
    expect(within(accountCard()).getByRole('button', { name: '로그아웃' })).toBeTruthy();
    expect(within(accountCard()).getByRole('button', { name: '회원탈퇴' })).toBeTruthy();
  });

  it('탈퇴 확인 창도 같은 표기이고, 외부 계정 자체는 지워지지 않는다고 알려요', () => {
    signIn({ id: 'u', email: null, provider: 'kakao' });
    open();
    fireEvent.click(within(accountCard()).getByRole('button', { name: '회원탈퇴' }));
    expect(screen.getByText('로그인 계정(카카오 · 이메일 없음)')).toBeTruthy();
    expect(screen.getByText('카카오·구글·Apple 계정 자체는 지워지지 않아요.')).toBeTruthy();
  });
});

describe('로그인 전', () => {
  it('"로그인" → /auth (이메일 로그인 문구 없음), 누르면 설정으로 돌아올 경로를 저장해요', () => {
    open();
    const card = accountCard();
    expect(within(card).queryByText(/이메일 로그인|비밀번호/)).toBeNull();
    const link = within(card).getByRole('link', { name: '로그인' });
    expect(link.getAttribute('href')).toBe('/auth');
    fireEvent.click(link);
    expect(consumeReturnPath()).toBe('/settings?tab=security');
  });
});
