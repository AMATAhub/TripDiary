/**
 * /join/:token 참여 화면 (docs/design/collab.md 5장): 토큰 형식 · 로그인 전 · 미리보기 · 닉네임 먼저 · 참여 · 오류.
 */
import { act, cleanup, fireEvent, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { LOGIN_RETURN_KEY } from '@/data/supabase/loginFlow';
import { resetCollab, setProfile } from '@/data/supabase/collabState';
import { ME, fakeCollab, makeStore, renderUi, resetFakeCollab } from '../helpers/collabUi';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

const { default: JoinPage } = await import('@/features/collab/JoinPage');

const TOKEN = 'b'.repeat(64);
const PREVIEW = { tripTitle: '교토 가을 산책', ownerName: '지우', role: 'editor', expiresAt: null, alreadyMember: false, full: false };

async function open(token = TOKEN) {
  const store = await makeStore();
  renderUi(<JoinPage />, { store, path: `/join/${token}`, route: '/join/:token' });
}

const signIn = () => setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });

beforeEach(() => {
  resetFakeCollab();
  localStorage.clear();
  signIn();
  act(() => {
    resetCollab(ME);
    setProfile({ status: 'ready', nickname: '민지' });
  });
});
afterEach(() => {
  cleanup();
  act(() => resetCollab(null));
});

describe('들어오기 전', () => {
  it('토큰 형식이 틀리면 서버에 묻지 않고 열 수 없는 초대예요', async () => {
    await open('nope');
    expect(screen.getByText('열 수 없는 초대예요')).toBeTruthy();
    expect(screen.getByText(/이 기기의 기록은 그대로예요/)).toBeTruthy();
    expect(fakeCollab.previewInvite).not.toHaveBeenCalled();
  });

  it('로그인 전이면 로그인하고 같은 주소로 돌아오는 버튼', async () => {
    setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
    await open();
    expect(screen.getByText('함께 편집 초대를 받았어요')).toBeTruthy();
    expect(screen.getByRole('link', { name: '나중에 할게요' }).getAttribute('href')).toBe('/');
    fireEvent.click(screen.getByRole('link', { name: '로그인하고 초대 보기' }));
    expect(localStorage.getItem(LOGIN_RETURN_KEY)).toContain(`/join/${TOKEN}`);
    expect(fakeCollab.previewInvite).not.toHaveBeenCalled();
  });
});

describe('미리보기와 참여', () => {
  it('여행 이름·소유자 닉네임·안내 3줄을 보여 주고, 참여하면 계획 화면으로 주소를 바꿔요', async () => {
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: PREVIEW });
    fakeCollab.acceptInvite.mockResolvedValue({ ok: true, data: { ownerId: 'o', tripId: 'tr', role: 'editor', alreadyMember: false, localId: 'tr' } });
    await open();
    expect(await screen.findByText('교토 가을 산책')).toBeTruthy();
    expect(screen.getByText('지우님이 함께 편집하자고 초대했어요.')).toBeTruthy();
    expect(screen.getByText('사진은 나누지 않아요. 넣은 사람만 볼 수 있어요.')).toBeTruthy();
    expect(screen.queryByLabelText('멤버에게 보일 닉네임')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: '참여하기' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/plan?trip=tr'));
    expect(fakeCollab.acceptInvite).toHaveBeenCalledWith(TOKEN);
    expect(await screen.findByText("'교토 가을 산책'에 참여했어요.")).toBeTruthy();
  });

  it('닉네임이 비었으면 먼저 받아요: 비우고 누르면 오류, 적으면 저장한 뒤 참여', async () => {
    act(() => setProfile({ status: 'ready', nickname: '' }));
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: PREVIEW });
    fakeCollab.acceptInvite.mockResolvedValue({ ok: true, data: { ownerId: 'o', tripId: 'tr', role: 'editor', alreadyMember: false, localId: 'tr' } });
    await open();
    const field = await screen.findByLabelText('멤버에게 보일 닉네임');
    fireEvent.change(field, { target: { value: '  ' } });
    fireEvent.click(screen.getByRole('button', { name: '참여하기' }));
    expect(screen.getByText('닉네임을 적어 주세요. 멤버에게는 닉네임만 보여요.')).toBeTruthy();
    expect(fakeCollab.acceptInvite).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: '민지' } });
    fireEvent.click(screen.getByRole('button', { name: '참여하기' }));
    await waitFor(() => expect(fakeCollab.acceptInvite).toHaveBeenCalled());
    expect(fakeCollab.saveNickname).toHaveBeenCalledWith('민지');
  });

  it('닉네임 저장이 실패하면 참여하지 않아요', async () => {
    act(() => setProfile({ status: 'ready', nickname: '' }));
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: PREVIEW });
    fakeCollab.saveNickname.mockResolvedValue({ ok: false, error: '서버에 연결하지 못했어요.', reason: 'network' });
    await open();
    fireEvent.change(await screen.findByLabelText('멤버에게 보일 닉네임'), { target: { value: '민지' } });
    fireEvent.click(screen.getByRole('button', { name: '참여하기' }));
    expect(await screen.findByText('닉네임을 저장하지 못했어요. 잠시 뒤 다시 해 주세요.')).toBeTruthy();
    expect(fakeCollab.acceptInvite).not.toHaveBeenCalled();
  });

  it('이 기기에 같은 여행 번호가 있어 못 받으면 안내를 보여요', async () => {
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: PREVIEW });
    fakeCollab.acceptInvite.mockResolvedValue({ ok: true, data: { ownerId: 'o', tripId: 'tr', role: 'editor', alreadyMember: false, localId: null } });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '참여하기' }));
    expect(await screen.findByText(/참여했어요. 그런데 이 기기에 같은 여행 번호를 쓰는 여행이 있어서/)).toBeTruthy();
    expect(screen.getByTestId('where').textContent).toBe(`/join/${TOKEN}`);
  });

  it('이미 멤버면 여행 열기, 자리가 다 찼으면 안내', async () => {
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: { ...PREVIEW, alreadyMember: true } });
    await open();
    expect(await screen.findByText('이미 함께 편집하고 있는 여행이에요.')).toBeTruthy();
    expect(screen.getByRole('button', { name: '여행 열기' })).toBeTruthy();
    cleanup();
    fakeCollab.previewInvite.mockResolvedValue({ ok: true, data: { ...PREVIEW, full: true } });
    await open();
    expect(await screen.findByText(/소유자에게 자리를 만들어 달라고 해 주세요/)).toBeTruthy();
    expect(screen.queryByRole('button', { name: '참여하기' })).toBeNull();
  });
});

describe('오류', () => {
  it.each([
    ['expired', '끝난 초대예요'],
    ['rate_limited', '잠시 뒤 다시 해 주세요'],
    ['member_limit', '자리가 다 찼어요'],
  ] as const)('%s → %s', async (reason, title) => {
    fakeCollab.previewInvite.mockResolvedValue({ ok: false, error: '서버 문구예요.', reason });
    await open();
    expect(await screen.findByText(title)).toBeTruthy();
    expect(screen.getByText('서버 문구예요. 이 기기의 기록은 그대로예요.')).toBeTruthy();
    expect(screen.getByRole('link', { name: '홈으로' })).toBeTruthy();
  });

  it('네트워크 오류는 다시 시도할 수 있어요', async () => {
    fakeCollab.previewInvite.mockResolvedValueOnce({ ok: false, error: '서버에 연결하지 못했어요. 잠시 뒤 다시 해 주세요.', reason: 'network' });
    fakeCollab.previewInvite.mockResolvedValueOnce({ ok: true, data: PREVIEW });
    await open();
    fireEvent.click(await screen.findByRole('button', { name: '다시 시도' }));
    expect(await screen.findByText('교토 가을 산책')).toBeTruthy();
    expect(fakeCollab.previewInvite).toHaveBeenCalledTimes(2);
  });
});
