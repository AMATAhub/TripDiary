/**
 * 함께 편집 시트 (docs/design/collab.md 3장): 로그인 전 · 소유자(편집 링크·이메일로 추가·멤버·대기 초대·10명) · 편집자(나가기).
 */
import { act, cleanup, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest';
import { setAuthState } from '@/data/supabase/authState';
import { resetCollab, setCollabAccess, setProfile, setTripMembers } from '@/data/supabase/collabState';
import { FRIEND, ME, OWNER, fakeCollab, makeStore, member, polyfillDialog, renderUi, resetFakeCollab } from '../helpers/collabUi';

vi.mock('@/data/supabase/collab', async () => (await import('../helpers/collabUi')).fakeCollab);

const { CollabSheet } = await import('@/features/collab/CollabSheet');

const TRIP = { id: 'tr', name: '교토 가을 산책' };
const LINK = { inviteId: 'inv-link', token: 'a'.repeat(64), role: 'editor', expiresAt: '2026-12-07T06:00:00.000Z', maxUses: 10, url: `https://example.test/join/${'a'.repeat(64)}` };

beforeAll(polyfillDialog);
beforeEach(() => {
  resetFakeCollab();
  localStorage.clear();
  setAuthState({ status: 'signed-in', user: { id: ME, email: 'me@example.com', provider: 'google' }, linkError: null, recovery: false });
  act(() => {
    resetCollab(ME);
    setProfile({ status: 'ready', nickname: '지우' });
  });
});
afterEach(() => {
  cleanup();
  act(() => resetCollab(null));
});

async function openSheet() {
  const store = await makeStore();
  renderUi(<CollabSheet trip={TRIP} open onClose={() => undefined} />, { store, path: '/plan?trip=tr' });
  return screen.getByRole('dialog', { name: '함께 편집' });
}

function seedOwner(extra = [member(FRIEND, '민지', 'editor', false, '2026-11-28T03:00:00.000Z')]) {
  act(() => setTripMembers('tr', { status: 'ready', list: [member(ME, '지우', 'owner', true), ...extra] }));
}

describe('먼저 가르는 상태', () => {
  it('로그인 전이면 로그인 안내와 로그인 버튼만 보여요', async () => {
    setAuthState({ status: 'signed-out', user: null, linkError: null, recovery: false });
    const sheet = await openSheet();
    expect(within(sheet).getByText('로그인하면 함께 편집할 수 있어요')).toBeTruthy();
    expect(within(sheet).getByRole('link', { name: '로그인' }).getAttribute('href')).toBe('/auth');
    expect(within(sheet).queryByText('편집 링크')).toBeNull();
  });

  it('멤버를 못 불러오면 오류 문구와 다시 불러오기', async () => {
    act(() => setTripMembers('tr', { status: 'error', list: [], error: '서버에 연결하지 못했어요.' }));
    const sheet = await openSheet();
    expect(within(sheet).getByText(/멤버를 불러오지 못했어요. 여행 기록은 그대로예요./)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: '다시 불러오기' }));
    await waitFor(() => expect(fakeCollab.refreshMembers).toHaveBeenCalledWith('tr'));
  });
});

describe('소유자 보기', () => {
  it('링크가 없으면 만들기 → 주소·복사·사용 횟수가 보여요', async () => {
    seedOwner();
    fakeCollab.createLinkInvite.mockResolvedValue({ ok: true, data: LINK });
    const sheet = await openSheet();
    const create = await within(sheet).findByRole('button', { name: '편집 링크 만들기' });
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [{ id: 'inv-link', kind: 'link', role: 'editor', email: null, createdAt: '2026-11-30T06:00:00.000Z', expiresAt: LINK.expiresAt, maxUses: 10, uses: 2, usable: true }] });
    fireEvent.click(create);
    expect(await within(sheet).findByRole('button', { name: '링크 복사' })).toBeTruthy();
    expect(fakeCollab.createLinkInvite).toHaveBeenCalledWith('tr');
    expect((within(sheet).getByRole('textbox', { name: '편집 링크' }) as HTMLInputElement).value).toBe(LINK.url);
    expect(await within(sheet).findByText(/2\/10번 사용/)).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: '새 링크 만들기' })).toBeTruthy();
    expect(within(sheet).getByRole('button', { name: '링크 끄기' })).toBeTruthy();
  });

  it('다른 기기에서 만든 링크는 복사할 수 없다고 알리고, 새로 만들 때 확인 창을 띄워요', async () => {
    seedOwner();
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [{ id: 'old', kind: 'link', role: 'editor', email: null, createdAt: '2026-11-30T06:00:00.000Z', expiresAt: LINK.expiresAt, maxUses: 10, uses: 0, usable: true }] });
    const sheet = await openSheet();
    expect(await within(sheet).findByText(/다른 기기에서 만들었어요/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: '새 링크 만들기' }));
    const confirm = screen.getByRole('dialog', { name: '새 링크를 만들까요?' });
    expect(within(confirm).getByText('지금 링크는 바로 꺼져요. 이미 참여한 사람은 그대로예요.')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: '링크 끄기' }));
    await waitFor(() => expect(fakeCollab.revokeInvite).toHaveBeenCalledWith('tr', 'old'));
    expect(await within(sheet).findByText('편집 링크를 껐어요. 이미 참여한 사람은 그대로예요.')).toBeTruthy();
  });

  it('이메일로 추가: 메일을 보내지 않는다는 안내 · Apple 안내 · 형식 검사 · 계정 유무를 말하지 않는 결과', async () => {
    seedOwner();
    const sheet = await openSheet();
    expect(within(sheet).getByText('메일은 보내지 않아요. 그 이메일 계정으로 TripDiary에 로그인하면 초대가 보여요.')).toBeTruthy();
    expect(within(sheet).getByText(/이메일 가리기/)).toBeTruthy();
    const field = within(sheet).getByLabelText('이메일');
    fireEvent.change(field, { target: { value: 'not-mail' } });
    fireEvent.click(within(sheet).getByRole('button', { name: '추가' }));
    expect(within(sheet).getByText('이메일 주소를 확인해 주세요.')).toBeTruthy();
    expect(fakeCollab.inviteByEmail).not.toHaveBeenCalled();
    fireEvent.change(field, { target: { value: ' Friend@Example.com ' } });
    fireEvent.keyDown(field, { key: 'Enter' });
    await waitFor(() => expect(fakeCollab.inviteByEmail).toHaveBeenCalledWith('tr', 'friend@example.com'));
    expect(await within(sheet).findByText('friend@example.com로 초대해 뒀어요. 그 계정으로 로그인하면 초대가 보여요.')).toBeTruthy();
    expect((field as HTMLInputElement).value).toBe('');
  });

  it('대기 중 초대를 취소하면 상태 줄에 되돌리기가 있어요', async () => {
    seedOwner();
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [{ id: 'e1', kind: 'email', role: 'editor', email: 'friend@example.com', createdAt: '2026-11-30T06:00:00.000Z', expiresAt: null, maxUses: 1, uses: 0, usable: true }] });
    const sheet = await openSheet();
    expect(await within(sheet).findByText('대기 중 1')).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: 'friend@example.com 초대 취소' }));
    await waitFor(() => expect(fakeCollab.revokeInvite).toHaveBeenCalledWith('tr', 'e1'));
    const status = within(sheet).getByRole('status');
    expect(within(status).getByText('friend@example.com 초대를 취소했어요.')).toBeTruthy();
    fireEvent.click(within(status).getByRole('button', { name: '되돌리기' }));
    await waitFor(() => expect(fakeCollab.inviteByEmail).toHaveBeenCalledWith('tr', 'friend@example.com'));
  });

  it('멤버 목록: 소유자 맨 앞 · 나 칩 · 역할 글자 · 편집자만 빼기(확인 창)', async () => {
    act(() => setTripMembers('tr', { status: 'ready', list: [member(FRIEND, '민지', 'editor'), member(ME, '지우', 'owner', true)] }));
    const sheet = await openSheet();
    const list = within(sheet).getByRole('list', { name: '멤버 2/10' });
    const rows = within(list).getAllByRole('listitem');
    expect(rows[0]?.textContent).toContain('지우');
    expect(rows[0]?.textContent).toContain('나');
    expect(rows[0]?.textContent).toContain('소유자');
    expect(rows[1]?.textContent).toContain('편집자');
    expect(within(sheet).queryByRole('button', { name: '지우 빼기' })).toBeNull();
    fireEvent.click(within(sheet).getByRole('button', { name: '민지 빼기' }));
    const confirm = screen.getByRole('dialog', { name: '민지님을 뺄까요?' });
    expect(within(confirm).getByText(/사본으로 남아요/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: '빼기' }));
    await waitFor(() => expect(fakeCollab.removeMember).toHaveBeenCalledWith('tr', FRIEND));
    expect(await within(sheet).findByText('민지님을 뺐어요.')).toBeTruthy();
  });

  it('살아 있는 편집 링크가 있으면 빼기 확인 창에서 링크도 꺼요(기본 켬). 뺀 사람이 같은 링크로 돌아오지 못하게', async () => {
    seedOwner();
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [{ id: 'old', kind: 'link', role: 'editor', email: null, createdAt: '2026-11-30T06:00:00.000Z', expiresAt: LINK.expiresAt, maxUses: 10, uses: 1, usable: true }] });
    const sheet = await openSheet();
    await within(sheet).findByText(/다른 기기에서 만들었어요/);
    fireEvent.click(within(sheet).getByRole('button', { name: '민지 빼기' }));
    const confirm = screen.getByRole('dialog', { name: '민지님을 뺄까요?' });
    const check = within(confirm).getByRole('checkbox', { name: /편집 링크도 끄기/ }) as HTMLInputElement;
    expect(check.checked).toBe(true);
    fireEvent.click(within(confirm).getByRole('button', { name: '빼기' }));
    await waitFor(() => expect(fakeCollab.revokeInvite).toHaveBeenCalledWith('tr', 'old'));
    expect(fakeCollab.removeMember).toHaveBeenCalledWith('tr', FRIEND);
    expect(await within(sheet).findByText('민지님을 빼고 편집 링크도 껐어요.')).toBeTruthy();
  });

  it('링크 끄기를 풀면 멤버만 빼요. 링크가 없으면 체크 칸도 없어요', async () => {
    seedOwner();
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [{ id: 'old', kind: 'link', role: 'editor', email: null, createdAt: '2026-11-30T06:00:00.000Z', expiresAt: LINK.expiresAt, maxUses: 10, uses: 1, usable: true }] });
    const sheet = await openSheet();
    await within(sheet).findByText(/다른 기기에서 만들었어요/);
    fireEvent.click(within(sheet).getByRole('button', { name: '민지 빼기' }));
    const confirm = screen.getByRole('dialog', { name: '민지님을 뺄까요?' });
    fireEvent.click(within(confirm).getByRole('checkbox', { name: /편집 링크도 끄기/ }));
    fireEvent.click(within(confirm).getByRole('button', { name: '빼기' }));
    expect(await within(sheet).findByText('민지님을 뺐어요.')).toBeTruthy();
    expect(fakeCollab.revokeInvite).not.toHaveBeenCalled();
    cleanup();

    seedOwner();
    fakeCollab.listInvites.mockResolvedValue({ ok: true, data: [] });
    const fresh = await openSheet();
    await within(fresh).findByRole('button', { name: '편집 링크 만들기' });
    fireEvent.click(within(fresh).getByRole('button', { name: '민지 빼기' }));
    expect(within(screen.getByRole('dialog', { name: '민지님을 뺄까요?' })).queryByRole('checkbox')).toBeNull();
  });

  it('10명이 차면 링크·이메일 대신 안내 하나', async () => {
    const others = Array.from({ length: 9 }, (_, index) => member(`cccccccc-0000-4000-8000-00000000000${index}`, `멤버${index}`, 'editor'));
    seedOwner(others);
    const sheet = await openSheet();
    await waitFor(() => expect(within(sheet).getByText('10명이 다 찼어요. 멤버를 빼면 다시 초대할 수 있어요.')).toBeTruthy());
    expect(within(sheet).queryByRole('button', { name: '편집 링크 만들기' })).toBeNull();
    expect(within(sheet).queryByLabelText('이메일')).toBeNull();
  });

  it('아직 올리지 않은 내 여행(멤버 목록이 비어 있음)에도 내 줄과 빈 상태 안내가 보여요', async () => {
    act(() => setTripMembers('tr', { status: 'ready', list: [] }));
    const sheet = await openSheet();
    expect(within(sheet).getByRole('list', { name: '멤버 1/10' }).textContent).toContain('지우');
    expect(within(sheet).getByText(/아직 함께하는 사람이 없어요/)).toBeTruthy();
  });
});

describe('편집자 보기', () => {
  it('링크·이메일·빼기가 없고, 소유자 안내와 나가기가 있어요', async () => {
    act(() => {
      setCollabAccess({ tr: { ownerId: OWNER, role: 'editor' } });
      setTripMembers('tr', { status: 'ready', list: [member(OWNER, '지우', 'owner'), member(ME, '민지', 'editor', true)] });
      setProfile({ status: 'ready', nickname: '민지' });
    });
    const sheet = await openSheet();
    expect(within(sheet).queryByText('편집 링크')).toBeNull();
    expect(within(sheet).queryByLabelText('이메일')).toBeNull();
    expect(within(sheet).queryByRole('button', { name: /빼기$/ })).toBeNull();
    expect(within(sheet).getByText('초대와 멤버 관리는 소유자 지우님이 해요.')).toBeTruthy();
    expect(within(sheet).getByText(/사진은 멤버와 나누지 않아요/)).toBeTruthy();
    fireEvent.click(within(sheet).getByRole('button', { name: '이 여행에서 나가기' }));
    const confirm = screen.getByRole('dialog', { name: '이 여행에서 나갈까요?' });
    expect(within(confirm).getByText(/'교토 가을 산책 \(내 사본\)'으로 남아요/)).toBeTruthy();
    fireEvent.click(within(confirm).getByRole('button', { name: '나가기' }));
    await waitFor(() => expect(fakeCollab.leaveTrip).toHaveBeenCalledWith('tr'));
  });

  it('닉네임이 비어 있으면 닉네임 칸을 보여 주고 저장해요', async () => {
    act(() => {
      setCollabAccess({ tr: { ownerId: OWNER, role: 'editor' } });
      setTripMembers('tr', { status: 'ready', list: [member(OWNER, '지우', 'owner'), member(ME, '멤버', 'editor', true)] });
      setProfile({ status: 'ready', nickname: '' });
    });
    const sheet = await openSheet();
    const field = within(sheet).getByLabelText('멤버에게 보일 내 닉네임');
    fireEvent.change(field, { target: { value: '민지' } });
    fireEvent.click(within(sheet).getByRole('button', { name: '저장' }));
    await waitFor(() => expect(fakeCollab.saveNickname).toHaveBeenCalledWith('민지'));
  });
});
