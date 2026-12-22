/** 계정이 바뀌어 "합칠지" 물어보는 동안에는 앞 사람 프로필을 새 계정에 올리지 않아요 (ProfileSync 화면 부품) */
import { act, cleanup, render, waitFor } from '@testing-library/react';
import { MemoryRouter } from 'react-router';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabMe } from '@/data/supabase/collabState';

const fake = vi.hoisted(() => ({ nickname: null as string | null, save: vi.fn(), prefs: { name: '민지', avatar: 'photo:a', cloudSyncOff: false } }));
const api = vi.hoisted(() => ({ getRemoteAvatar: vi.fn(async () => null), downloadAvatar: vi.fn(), uploadAvatar: vi.fn(async () => ({ version: 'v1' })), removeAvatar: vi.fn() }));
vi.mock('@/data/supabase/profileAvatar', () => api);
const store = { getState: () => ({ preferences: fake.prefs }), updatePreferences: vi.fn(), getPhotoBlob: vi.fn(async () => new Blob(['x'])), removePhotos: vi.fn(), addPhoto: vi.fn() };
vi.mock('@/data/hooks', () => ({ useStore: () => store, usePreferences: () => fake.prefs, useMyNickname: () => ({ nickname: fake.nickname, save: fake.save }) }));

const { ProfileSync } = await import('@/features/profile/ProfileSync');
const { writeProfileOwner } = await import('@/features/profile/profileSync');
const { ToastProvider } = await import('@/ui');
const ui = () => (
  <MemoryRouter>
    <ToastProvider>
      <ProfileSync />
    </ToastProvider>
  </MemoryRouter>
);

beforeEach(() => {
  localStorage.clear();
  Object.values(api).forEach((fn) => fn.mockClear());
  fake.save.mockClear();
  fake.nickname = null;
  resetCollab(null);
  setAuthState({ status: 'signed-in', user: { id: 'B', email: 'b@example.com', provider: 'google', providers: ['google'] } as never });
});
afterEach(cleanup);

it('이 기기를 쓸 계정이 정해지기 전(me 없음)에는 서버를 보지도 않아요', async () => {
  render(ui());
  await act(async () => {});
  expect(api.getRemoteAvatar).not.toHaveBeenCalled();
  act(() => setCollabMe('B'));
  await waitFor(() => expect(api.uploadAvatar).toHaveBeenCalledWith('B', expect.anything()));
});

it('앞 계정에서 받은 이름은 닉네임이 빈 새 계정에 올리지 않아요', async () => {
  writeProfileOwner({ name: { uid: 'A', value: '민지' }, photo: { uid: 'A', version: 'v', id: 'a' } });
  setCollabMe('B');
  fake.nickname = '';
  render(ui());
  await waitFor(() => expect(api.getRemoteAvatar).toHaveBeenCalled());
  await act(async () => {});
  expect(fake.save).not.toHaveBeenCalled();
  expect(api.uploadAvatar).not.toHaveBeenCalled();
});
