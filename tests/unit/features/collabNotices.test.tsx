/**
 * 같이 편집 알림·받은 초대 (docs/design/collab.md 6장, 9장).
 * - 사본 알림: 그 여행을 보던 화면은 사본으로 주소를 바꾸고 토스트 · 화면 맨 위 안내 · 알림 화면 카드(확인=dismiss)
 * - 받은 이메일 초대: 참여(닉네임이 비었으면 먼저) · 거절 · 빈 상태(가려진 이메일) · 종 숫자
 * - 실시간 끊김 칩은 5초 넘게 끊겼을 때만
 */
import { act, cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { type CollabNotice, dismissCollabNotice, pushCollabNotices, resetCollab, setCollabAccess, setEmailInvites, setProfile, setRealtimeStatus } from '@/data/supabase/collabState';
import { ME, OWNER, fakeCollab, makeStore, polyfillDialog, renderUi, resetFakeCollab } from '../helpers/collabUi';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

/** 사본 올리기 뒤 "서버에 올라갔는지"는 동기화 세션의 remoteRevOf로 봐요. 테스트마다 올라감·안 올라감을 바꿔요. */
const upload = vi.hoisted(() => ({ landed: true }));
vi.mock('@/data/supabase/sync', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@/data/supabase/sync')>()),
  getSyncSession: () => ({ userId: 'me', sync: { remoteRevOf: () => Promise.resolve(upload.landed ? 1 : undefined) } }),
}));

const { CollabNoticeCard, CollabNoticeNote, redirectFor } = await import('@/features/collab/CollabNoticeHost');
const { InviteInbox } = await import('@/features/collab/InviteInbox');
const { RealtimeChip, OFFLINE_CHIP_DELAY_MS } = await import('@/features/collab/chips');
const { useUnreadNotifications } = await import('@/features/notifications/NotificationBell');

function UnreadProbe() {
  return <span data-testid="unread">{useUnreadNotifications()}</span>;
}

const NOTICE: CollabNotice = {
  id: 'detached:copy',
  kind: 'detached',
  tripId: 'copy',
  fromId: 'tr',
  name: '교토 가을 산책',
  copyName: '교토 가을 산책 (내 사본)',
  reason: 'deleted',
  title: "소유자가 '교토 가을 산책' 여행을 지웠어요",
  message: "지금까지의 내용은 이 기기에 '교토 가을 산책 (내 사본)'으로 남겼어요. 사본은 클라우드에 올리지 않아요.",
};

const INVITE = { inviteId: 'e1', ownerId: OWNER, tripId: 'tr', tripTitle: '오사카 먹방', ownerName: '지우', role: 'editor' as const, createdAt: '2026-11-30T03:00:00.000Z' };

beforeAll(polyfillDialog);
beforeEach(() => {
  resetFakeCollab();
  upload.landed = true;
  sessionStorage.clear();
  setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });
  act(() => {
    resetCollab(ME);
    setProfile({ status: 'ready', nickname: '민지' });
  });
});
afterEach(() => {
  cleanup();
  vi.useRealTimers();
  act(() => {
    resetCollab(null);
    dismissCollabNotice(NOTICE.id); // 알림은 resetCollab이 남겨 둬요
  });
});

describe('사본 알림', () => {
  it('redirectFor: ?trip=와 여행 수정 주소만 사본으로 바꿔요', () => {
    expect(redirectFor('/plan', '?trip=tr&tab=map', 'tr', 'copy')).toBe('/plan?trip=copy&tab=map');
    expect(redirectFor('/trips/tr/edit', '', 'tr', 'copy')).toBe('/trips/copy/edit');
    expect(redirectFor('/plan', '?trip=other', 'tr', 'copy')).toBeNull();
    expect(redirectFor('/trips', '', 'tr', 'copy')).toBeNull();
  });

  it('그 여행을 보던 화면은 주소를 사본으로 바꾸고 토스트를 띄워요. 화면 맨 위 안내에서 올리기·확인', async () => {
    const store = await makeStore();
    renderUi(<CollabNoticeNote />, { store, path: '/plan?trip=tr' });
    act(() => pushCollabNotices([NOTICE]));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/plan?trip=copy'));
    expect(await screen.findAllByText(NOTICE.title)).not.toHaveLength(0);
    expect(screen.getByText(NOTICE.message)).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: '내 계정에 올리기' }));
    await waitFor(() => expect(fakeCollab.uploadLocalCopy).toHaveBeenCalledWith('copy'));
    expect(await screen.findByText("'교토 가을 산책 (내 사본)'을 내 계정에 올렸어요. 이제 내 여행이에요.")).toBeTruthy();
    expect(screen.queryByText(NOTICE.message)).toBeNull();
  });

  it('올리기가 서버에 닿지 않았으면(오프라인·실패) 올렸다고 하지 않고 안내를 남겨요', async () => {
    upload.landed = false;
    const store = await makeStore();
    renderUi(<CollabNoticeNote />, { store, path: '/plan?trip=copy' });
    act(() => pushCollabNotices([NOTICE]));
    fireEvent.click(await screen.findByRole('button', { name: '내 계정에 올리기' }));
    await waitFor(() => expect(fakeCollab.uploadLocalCopy).toHaveBeenCalledWith('copy'));
    expect(await screen.findByText('아직 올리지 못했어요. 인터넷 연결을 확인하고 다시 눌러 주세요. 사본은 이 기기에 그대로예요.')).toBeTruthy();
    expect(screen.queryByText("'교토 가을 산책 (내 사본)'을 내 계정에 올렸어요. 이제 내 여행이에요.")).toBeNull();
    expect(screen.getByText(NOTICE.message)).toBeTruthy();
  });

  it('다른 화면이면 주소는 그대로, 토스트에 사본 열기. 알림 화면 카드는 확인을 누르면 사라져요', async () => {
    const store = await makeStore();
    renderUi(<CollabNoticeCard />, { store, path: '/notifications' });
    act(() => pushCollabNotices([NOTICE]));
    const card = await screen.findByRole('region', { name: '함께 편집' });
    expect(screen.getByTestId('where').textContent).toBe('/notifications');
    expect(screen.getByRole('button', { name: '사본 열기' })).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: `${NOTICE.title} 확인` }));
    expect(screen.queryByRole('region', { name: '함께 편집' })).toBeNull();
  });

  it('로그아웃 상태면 내 계정에 올리기를 숨겨요', async () => {
    setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
    const store = await makeStore();
    renderUi(<CollabNoticeCard />, { store, path: '/notifications' });
    act(() => pushCollabNotices([NOTICE]));
    await screen.findByRole('region', { name: '함께 편집' });
    expect(screen.queryByRole('button', { name: '내 계정에 올리기' })).toBeNull();
  });
});

describe('받은 이메일 초대', () => {
  it('알림 화면에서는 초대가 없으면 카드를 그리지 않아요. 설정에서는 빈 상태(가려진 이메일 안내)', async () => {
    setAuthState({ status: 'signed-in', user: { id: ME, email: 'x@privaterelay.appleid.com', provider: 'apple' }, linkError: null, recovery: false });
    act(() => setEmailInvites({ status: 'ready', list: [] }));
    const store = await makeStore();
    renderUi(
      <>
        <InviteInbox variant="notifications" />
        <InviteInbox variant="settings" />
      </>,
      { store },
    );
    expect(screen.queryByRole('region', { name: '함께 편집 초대' })).toBeNull();
    const settings = screen.getByRole('region', { name: '받은 초대' });
    expect(within(settings).getByText('받은 초대가 없어요')).toBeTruthy();
    expect(within(settings).getByText(/지금 계정은 Apple · 이메일 가림이라 이메일 초대를 받을 수 없어요/)).toBeTruthy();
  });

  it('참여하면 계획 화면으로 옮기고, 거절하면 토스트', async () => {
    act(() => setEmailInvites({ status: 'ready', list: [INVITE, { ...INVITE, inviteId: 'e2', tripTitle: '삿포로 눈' }] }));
    fakeCollab.acceptEmailInvite.mockResolvedValue({ ok: true, data: { ownerId: OWNER, tripId: 'tr', role: 'editor', alreadyMember: false, localId: 'tr' } });
    const store = await makeStore();
    renderUi(<InviteInbox variant="notifications" />, { store, path: '/notifications' });
    const card = screen.getByRole('region', { name: '함께 편집 초대' });
    expect(within(card).getByText('2개')).toBeTruthy();
    expect(within(card).getAllByText(/지우님이 초대했어요/)).toHaveLength(2);
    fireEvent.click(within(card).getByRole('button', { name: '삿포로 눈 초대 거절' }));
    await waitFor(() => expect(fakeCollab.declineEmailInvite).toHaveBeenCalledWith('e2'));
    expect(await screen.findByText('초대를 거절했어요.')).toBeTruthy();
    fireEvent.click(within(card).getByRole('button', { name: '오사카 먹방 참여하기' }));
    await waitFor(() => expect(screen.getByTestId('where').textContent).toBe('/plan?trip=tr'));
    expect(await screen.findByText("'오사카 먹방'에 참여했어요.")).toBeTruthy();
  });

  it('닉네임이 비었으면 작은 창에서 먼저 받고 참여해요', async () => {
    act(() => {
      setProfile({ status: 'ready', nickname: '' });
      setEmailInvites({ status: 'ready', list: [INVITE] });
    });
    fakeCollab.acceptEmailInvite.mockResolvedValue({ ok: true, data: { ownerId: OWNER, tripId: 'tr', role: 'editor', alreadyMember: false, localId: null } });
    const store = await makeStore();
    renderUi(<InviteInbox variant="settings" />, { store });
    fireEvent.click(screen.getByRole('button', { name: '오사카 먹방 참여하기' }));
    const dialog = screen.getByRole('dialog', { name: '멤버에게 보일 닉네임' });
    fireEvent.change(within(dialog).getByLabelText('멤버에게 보일 닉네임'), { target: { value: '민지' } });
    fireEvent.click(within(dialog).getByRole('button', { name: '저장하고 참여하기' }));
    await waitFor(() => expect(fakeCollab.acceptEmailInvite).toHaveBeenCalledWith('e1'));
    expect(fakeCollab.saveNickname).toHaveBeenCalledWith('민지');
    expect(await screen.findByText(/참여했어요. 그런데 이 기기에 같은 여행 번호를/)).toBeTruthy();
  });

  it('계정 메뉴 알림 수: 안 읽은 알림 수에 받은 초대 수를 더해요', async () => {
    act(() => setEmailInvites({ status: 'ready', list: [INVITE] }));
    const store = await makeStore();
    renderUi(<UnreadProbe />, { store });
    expect(screen.getByTestId('unread').textContent).toBe('1');
  });
});

describe('실시간 끊김 칩', () => {
  it('5초 넘게 끊겼을 때만 보이고, 다시 연결되면 사라져요', async () => {
    vi.useFakeTimers();
    act(() => setCollabAccess({ tr: { ownerId: OWNER, role: 'editor' } }));
    const store = new (await import('@/data/store')).AppStore(new (await import('@/data/memoryRepository')).MemoryRepository());
    const { StoreProvider } = await import('@/data/hooks');
    render(
      <StoreProvider store={store}>
        <RealtimeChip tripId="tr" />
      </StoreProvider>,
    );
    act(() => setRealtimeStatus('tr', 'offline'));
    act(() => vi.advanceTimersByTime(OFFLINE_CHIP_DELAY_MS - 100));
    expect(screen.queryByText('실시간 끊김')).toBeNull();
    act(() => vi.advanceTimersByTime(200));
    expect(screen.getByText('실시간 끊김')).toBeTruthy();
    act(() => setRealtimeStatus('tr', 'live'));
    expect(screen.queryByText('실시간 끊김')).toBeNull();
  });
});
