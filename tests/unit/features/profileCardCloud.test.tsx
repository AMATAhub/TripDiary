/**
 * 로그인했을 때 프로필 저장은 계정에도 올라가요(앱·웹 등 다른 기기에서 같은 프로필이 보이게).
 * 계정에 못 올리면 이 기기도 바꾸지 않고 다시 누를 수 있게 둬요.
 */
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';

const fake = vi.hoisted(() => ({
  name: '여행자A',
  nickname: '여행자A' as string | null,
  save: vi.fn(),
  updatePreferences: vi.fn(),
}));

vi.mock('@/data/hooks', () => ({
  usePreferences: () => ({ name: fake.name, cloudSyncOff: false }),
  useStore: () => ({ updatePreferences: fake.updatePreferences, addPhoto: vi.fn(), removePhotos: vi.fn() }),
  useTrips: () => [],
  useAppState: () => ({ photos: [] }),
  useImageUrl: () => ({ url: null, loading: false, failed: false }),
  useMyNickname: () => ({ status: 'ready', nickname: fake.nickname, needsNickname: false, error: null, refresh: vi.fn(), save: fake.save }),
}));

const { ProfileCard, NAME_UPLOAD_FAILED } = await import('@/features/profile/ProfileCards');
const { ToastProvider } = await import('@/ui');

function rename(next: string) {
  render(
    <MemoryRouter>
      <ToastProvider>
        <ProfileCard />
      </ToastProvider>
    </MemoryRouter>,
  );
  fireEvent.change(screen.getByLabelText('이름'), { target: { value: next } });
  fireEvent.click(screen.getByRole('button', { name: '변경 적용' }));
}

describe('프로필 이름 — 계정에도 저장', () => {
  beforeEach(() => {
    fake.save.mockReset();
    fake.updatePreferences.mockReset();
    fake.nickname = '여행자A';
    setAuthState({ status: 'signed-in', user: { id: 'u1', email: 'a@example.com', provider: 'apple', providers: ['apple'] } as never });
  });
  afterEach(cleanup);

  it('로그인했으면 계정 닉네임에 먼저 저장하고, 이 기기에도 저장해요', async () => {
    fake.save.mockResolvedValue({ ok: true, data: '민지' });
    rename(' 민지 ');
    await waitFor(() => expect(fake.updatePreferences).toHaveBeenCalled());
    expect(fake.save).toHaveBeenCalledWith('민지');
    expect(fake.updatePreferences.mock.calls[0]?.[0]({ name: '여행자A' })).toMatchObject({ name: '민지' });
  });

  it('계정에 못 올리면 이 기기 이름도 그대로 두고 알려요', async () => {
    fake.save.mockResolvedValue({ ok: false, reason: 'network', error: 'x' });
    rename('민지');
    expect(await screen.findByText(NAME_UPLOAD_FAILED)).toBeTruthy();
    expect(fake.updatePreferences).not.toHaveBeenCalled();
  });

  it('로그인 전(닉네임 없음)에는 이 기기에만 저장해요', async () => {
    fake.nickname = null;
    rename('민지');
    await waitFor(() => expect(fake.updatePreferences).toHaveBeenCalled());
    expect(fake.save).not.toHaveBeenCalled();
  });
});
