/**
 * 설정 › 계정·보안 › 회원탈퇴: Apple로 가입한 계정은 "Apple로 한 번 더 확인" 단계가 있어요 (심사 지침 5.1.1(v)).
 * Apple 아닌 계정은 예전 흐름 그대로예요. 데이터 층(confirmAppleForDeletion·deleteAccount 등)은 가짜예요.
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { StoreProvider } from '@/data/hooks';
import { MemoryRepository } from '@/data/memoryRepository';
import { AppStore } from '@/data/store';
import { type AuthUser, setAuthState } from '@/data/supabase/authState';
import { ToastProvider } from '@/ui';

const fake = vi.hoisted(() => ({
  confirmAppleForDeletion: vi.fn(),
  deleteAccount: vi.fn(),
  appleConfirmState: vi.fn(),
  cancelAppleConfirm: vi.fn(),
  appleRevokeAvailable: vi.fn(),
}));
vi.mock('@/data/supabase/config', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/config')>();
  return { ...actual, isCloudConfigured: () => true };
});
vi.mock('@/data/supabase/auth', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/data/supabase/auth')>();
  const { useSyncExternalStore } = await import('react');
  const store = await import('@/data/supabase/authState');
  return { ...actual, ...fake, useAuth: () => useSyncExternalStore(store.subscribeAuth, store.getAuthState, store.getAuthState) };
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
const dialog = () => screen.getByRole('dialog');
const DELETED = '탈퇴했어요. 클라우드의 계정과 기록을 모두 지웠어요. 이 기기의 기록은 그대로예요.';
const APPLE_USER: AuthUser = { id: 'u1', email: 'ab12@privaterelay.appleid.com', provider: 'apple', providers: ['apple'] };

beforeAll(() => {
  HTMLDialogElement.prototype.showModal = function showModal(this: HTMLDialogElement) {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close(this: HTMLDialogElement) {
    this.removeAttribute('open');
    this.dispatchEvent(new Event('close'));
  };
});

beforeEach(() => {
  localStorage.clear();
  for (const fn of Object.values(fake)) fn.mockReset();
  fake.appleConfirmState.mockResolvedValue('none');
  fake.appleRevokeAvailable.mockResolvedValue(true);
  fake.deleteAccount.mockResolvedValue({ ok: true, message: DELETED });
  setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
});
afterEach(cleanup);

function startDelete() {
  fireEvent.click(within(accountCard()).getByRole('button', { name: '회원탈퇴' }));
}

describe('Apple 아닌 계정: 예전 흐름 그대로', () => {
  it.each([
    { id: 'u', email: null, provider: 'kakao' as const },
    { id: 'u', email: 'a@example.com', provider: 'google' as const, providers: ['google' as const] },
  ])('%o: Apple 단계 없이 "탈퇴하고 클라우드 기록 지우기" → deleteAccount()', async (user) => {
    signIn(user);
    open();
    startDelete();
    expect(within(dialog()).queryByText(/Apple로 한 번 더 확인/)).toBeNull();
    expect(within(dialog()).queryByRole('button', { name: 'Apple로 확인하고 탈퇴' })).toBeNull();
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(screen.getByText(DELETED)).toBeTruthy());
    expect(fake.deleteAccount).toHaveBeenCalledWith({});
    expect(fake.confirmAppleForDeletion).not.toHaveBeenCalled();
  });
});

describe('Apple로 가입한 계정', () => {
  it('구글로 만들고 Apple을 연결한 계정도 Apple 단계가 있어요', () => {
    signIn({ id: 'u', email: 'a@example.com', provider: 'google', providers: ['google', 'apple'] });
    open();
    startDelete();
    expect(within(dialog()).getByText('Apple로 가입한 계정이에요. Apple 연결도 끊으려면 Apple로 한 번 더 확인해요.')).toBeTruthy();
  });

  it('확인 창: 안내 한 줄, "Apple로 확인하고 탈퇴"와 "Apple 확인 없이 탈퇴"', () => {
    signIn(APPLE_USER);
    open();
    startDelete();
    expect(within(dialog()).getByText('Apple로 가입한 계정이에요. Apple 연결도 끊으려면 Apple로 한 번 더 확인해요.')).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Apple로 확인하고 탈퇴' })).toBeTruthy();
    expect(within(dialog()).getByRole('button', { name: 'Apple 확인 없이 탈퇴' })).toBeTruthy();
    expect(within(dialog()).queryByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' })).toBeNull();
  });

  it('아이폰 앱: Apple로 확인하면 곧바로 Apple 연결 끊기와 함께 탈퇴해요', async () => {
    fake.confirmAppleForDeletion.mockResolvedValue({ ok: true, message: 'Apple로 확인했어요.' });
    fake.deleteAccount.mockResolvedValue({ ok: true, message: '탈퇴했어요. 클라우드의 계정과 기록을 모두 지우고 Apple 연결도 끊었어요. 이 기기의 기록은 그대로예요.', appleRevoke: 'revoked' });
    signIn(APPLE_USER);
    open();
    startDelete();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apple로 확인하고 탈퇴' }));
    await waitFor(() => expect(screen.getByText(/Apple 연결도 끊었어요/)).toBeTruthy());
    expect(fake.confirmAppleForDeletion).toHaveBeenCalledTimes(1);
    expect(fake.deleteAccount).toHaveBeenCalledWith({ revokeApple: true });
    expect(screen.queryByText(/Apple 연결은 끊지 못했어요/)).toBeNull();
  });

  it('브라우저: Apple 화면으로 이동하면 탈퇴는 아직 하지 않고 기다려요', async () => {
    fake.confirmAppleForDeletion.mockResolvedValue({ ok: true, message: '로그인 화면으로 이동해요.', redirecting: true });
    signIn(APPLE_USER);
    open();
    startDelete();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apple로 확인하고 탈퇴' }));
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '확인하는 중…' })).toHaveProperty('disabled', true));
    expect(fake.deleteAccount).not.toHaveBeenCalled();
  });

  it('Apple 확인을 취소하면 오류 문구를 보여 주고 탈퇴하지 않아요', async () => {
    fake.confirmAppleForDeletion.mockResolvedValue({ ok: false, error: 'Apple 로그인을 멈췄어요.', cancelled: true });
    signIn(APPLE_USER);
    open();
    startDelete();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apple로 확인하고 탈퇴' }));
    await waitFor(() => expect(within(dialog()).getByText('Apple 로그인을 멈췄어요.')).toBeTruthy());
    expect(fake.deleteAccount).not.toHaveBeenCalled();
  });

  it('Apple 확인 없이 탈퇴하면 revokeApple 없이 지우고, 직접 끊는 방법을 알려요', async () => {
    signIn(APPLE_USER);
    open();
    startDelete();
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apple 확인 없이 탈퇴' }));
    await waitFor(() => expect(screen.getByText(DELETED)).toBeTruthy());
    expect(fake.deleteAccount).toHaveBeenCalledWith({});
    expect(fake.confirmAppleForDeletion).not.toHaveBeenCalled();
    expect(screen.getByText(/Apple 연결은 그대로예요\..*appleid\.apple\.com › 로그인 및 보안 › Apple로 로그인/)).toBeTruthy();
  });

  it('Apple 확인 화면에서 돌아오면(ready) 창이 다시 열리고, 탈퇴하면 Apple 연결도 끊어요', async () => {
    fake.appleConfirmState.mockResolvedValue('ready');
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByText('Apple로 확인했어요. 탈퇴하면 Apple 연결도 함께 끊어요.')).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledWith({ revokeApple: true }));
  });

  it('철회가 실패해도 탈퇴는 끝나고, Apple 연결을 직접 끊는 방법을 알려요', async () => {
    fake.appleConfirmState.mockResolvedValue('ready');
    fake.deleteAccount.mockResolvedValue({ ok: true, message: DELETED, appleRevoke: 'failed' });
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' })).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(screen.getByText(/Apple 연결은 끊지 못했어요/)).toBeTruthy());
    expect(screen.getByText(/아이폰 설정 › 내 이름 › 로그인 및 보안 › Apple로 로그인.*또는 appleid\.apple\.com › 로그인 및 보안 › Apple로 로그인/)).toBeTruthy();
    expect(screen.getByText(DELETED)).toBeTruthy();
  });

  it('돌아왔지만 끊을 값을 받지 못했으면(missing) 알리고 탈퇴는 할 수 있어요', async () => {
    fake.appleConfirmState.mockResolvedValue('missing');
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByText(/연결을 끊는 데 필요한 값을 받지 못했어요/)).toBeTruthy());
    expect(within(dialog()).getByText(/appleid\.apple\.com › 로그인 및 보안 › Apple로 로그인/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledWith({}));
  });

  it('missing이면 "Apple로 다시 확인"으로 한 번 더 확인할 수 있어요', async () => {
    fake.appleConfirmState.mockResolvedValue('missing');
    fake.confirmAppleForDeletion.mockResolvedValue({ ok: true, message: 'Apple로 확인했어요.' });
    fake.deleteAccount.mockResolvedValue({ ok: true, message: '탈퇴했어요. 클라우드의 계정과 기록을 모두 지우고 Apple 연결도 끊었어요. 이 기기의 기록은 그대로예요.', appleRevoke: 'revoked' });
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Apple로 다시 확인' })).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole('button', { name: 'Apple로 다시 확인' }));
    await waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledWith({ revokeApple: true }));
    expect(fake.confirmAppleForDeletion).toHaveBeenCalledTimes(1);
  });

  it('철회는 했지만 삭제가 실패하면, 다시 누를 때 Apple 확인 없이 revokeApple로 이어가요', async () => {
    fake.appleConfirmState.mockResolvedValue('ready');
    fake.deleteAccount.mockResolvedValueOnce({ ok: false, error: '계정을 지우지 못했어요.', appleRevoke: 'revoked' });
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' })).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(within(dialog()).getByText('계정을 지우지 못했어요.')).toBeTruthy());
    expect(within(dialog()).queryByRole('button', { name: 'Apple로 확인하고 탈퇴' })).toBeNull();
    expect(within(dialog()).getByText(/Apple 연결은 이미 끊었어요/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledTimes(2));
    expect(fake.deleteAccount).toHaveBeenLastCalledWith({ revokeApple: true });
    expect(fake.confirmAppleForDeletion).not.toHaveBeenCalled();
  });

  it('철회도 삭제도 실패하면 "Apple로 다시 확인"을 보여 줘요', async () => {
    fake.appleConfirmState.mockResolvedValue('ready');
    fake.deleteAccount.mockResolvedValueOnce({ ok: false, error: '계정을 지우지 못했어요.', appleRevoke: 'failed' });
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' })).toBeTruthy());
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: 'Apple로 다시 확인' })).toBeTruthy());
  });

  it('서버에 Apple 철회 설정이 없으면(configured: false) Apple 단계를 숨기고 바로 탈퇴 + 직접 끊는 안내', async () => {
    fake.appleRevokeAvailable.mockResolvedValue(false);
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(fake.appleRevokeAvailable).toHaveBeenCalled());
    startDelete();
    await waitFor(() => expect(within(dialog()).queryByRole('button', { name: 'Apple로 확인하고 탈퇴' })).toBeNull());
    expect(within(dialog()).getByText(/appleid\.apple\.com › 로그인 및 보안 › Apple로 로그인/)).toBeTruthy();
    fireEvent.click(within(dialog()).getByRole('button', { name: '탈퇴하고 클라우드 기록 지우기' }));
    await waitFor(() => expect(fake.deleteAccount).toHaveBeenCalledWith({}));
    expect(fake.confirmAppleForDeletion).not.toHaveBeenCalled();
    await waitFor(() => expect(screen.getByText(/Apple 연결은 그대로예요/)).toBeTruthy());
  });

  it('설정 확인을 읽지 못하면(null) 지금처럼 Apple 단계를 보여요', async () => {
    fake.appleRevokeAvailable.mockResolvedValue(null);
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(fake.appleRevokeAvailable).toHaveBeenCalled());
    startDelete();
    expect(within(dialog()).getByRole('button', { name: 'Apple로 확인하고 탈퇴' })).toBeTruthy();
  });

  it('Apple 아닌 계정은 서버 설정을 묻지 않아요', async () => {
    signIn({ id: 'u', email: 'a@example.com', provider: 'google', providers: ['google'] });
    open();
    startDelete();
    expect(fake.appleRevokeAvailable).not.toHaveBeenCalled();
  });

  it('다른 Apple 계정으로 돌아오면(mismatch) 창을 열지 않고 알려요', async () => {
    fake.appleConfirmState.mockResolvedValue('mismatch');
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(accountCard()).getByText(/탈퇴하려던 계정과 달라서 탈퇴하지 않았어요/)).toBeTruthy());
    expect(within(accountCard()).getByText(/방금 새로 만들어진 계정일 수 있어요\. 로그아웃한 뒤 원래 계정으로 다시 로그인해 주세요\./)).toBeTruthy();
    expect(screen.queryByRole('dialog')).toBeNull();
    expect(fake.deleteAccount).not.toHaveBeenCalled();
  });

  it('확인한 뒤 창을 닫으면 확인을 그만둬요', async () => {
    fake.appleConfirmState.mockResolvedValue('ready');
    signIn(APPLE_USER);
    open();
    await waitFor(() => expect(within(dialog()).getByRole('button', { name: '취소' })).toBeTruthy());
    act(() => fireEvent.click(within(dialog()).getByRole('button', { name: '취소' })));
    expect(fake.cancelAppleConfirm).toHaveBeenCalledTimes(1);
  });
});
